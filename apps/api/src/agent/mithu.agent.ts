import { randomUUID } from 'node:crypto';
import { GoogleGenAI, type Content, type FunctionCall, type Part } from '@google/genai';
import type { FastifyBaseLogger } from 'fastify';
import {
  and,
  desc,
  eq,
  sql,
  agentRuns,
  conversations,
  customers,
  customerPurchaseHistory,
  inventory,
  messages,
  orders,
  productCategories,
  products,
  stores,
  type Database,
} from '@dukaanmitra/database';
import { SOCKET_EVENTS, type MithuMode } from '@dukaanmitra/shared';
import type { McpClientManager } from '../mcp/client/manager.js';
import type { SocketService } from '../realtime/socket.js';
import type { CartService } from '../services/cart.service.js';
import { NotFoundError } from '../lib/errors.js';
import { buildMithuSystemPrompt } from './personality.js';
import { detectCustomerLanguage, getAgentFallbackText, type DetectedLanguage } from './language.js';
import { convertMcpToolsToGeminiDeclarations, injectServerToolContext } from './mcp-tool-bridge.js';
import { transitionOrderState, type AgentOrderState } from './order-state.js';

const MAX_TOOL_ROUNDS = 8;
const TOOL_TIMEOUT_MS = 15_000;

export interface ToolCallTraceEntry {
  toolName: string;
  server: string;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  summary: string;
}

export interface AssistantRichMetadata {
  detectedLanguage: DetectedLanguage;
  productCards?: Array<{
    productId: string;
    name: string;
    brand?: string | null;
    categoryName?: string | null;
    sku?: string | null;
    packSize?: string | null;
    unit: string;
    pricePaise: number;
    quantityOnHand: number;
    availabilityStatus?: 'in_stock' | 'low_stock' | 'out_of_stock';
    imageUrl?: string | null;
    imageUrls?: string[] | null;
  }>;
  substituteCards?: Array<{
    productId: string;
    name: string;
    packSize?: string | null;
    pricePaise: number;
    quantityOnHand: number;
    imageUrl?: string | null;
    reason?: string;
  }>;
  billPreview?: {
    subtotalPaise: number;
    taxPaise: number;
    discountPaise: number;
    totalPaise: number;
    items: Array<{
      productId: string;
      productName: string;
      quantity: number;
      unit: string;
      unitPricePaise: number;
      lineTotalPaise: number;
    }>;
  };
  finalizedBillId?: string;
  finalizedBillNumber?: string;
  triggeredReorders?: Array<{
    purchaseOrderId: string;
    poNumber: string;
    productName: string;
    supplierName: string;
    reorderQty: number;
  }>;
}

export interface HandleMessageResult {
  agentRunId: string;
  assistantMessage: {
    id: string;
    content: string;
    toolCallsJson: ToolCallTraceEntry[];
    metadataJson?: AssistantRichMetadata | null;
    createdAt: Date;
  };
  orderState: AgentOrderState;
  detectedLanguage: DetectedLanguage;
  usedFallback: boolean;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class MithuAgent {
  private readonly ai: GoogleGenAI;

  constructor(
    private readonly db: Database,
    private readonly socketService: SocketService,
    private readonly logger: FastifyBaseLogger,
    private readonly modelName: string,
    apiKey: string,
    private readonly getMcpClient: () => McpClientManager | undefined,
    private readonly cartService?: CartService,
  ) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  async handleCustomerMessage(params: {
    storeId: string;
    conversationId: string;
    customerText: string;
  }): Promise<HandleMessageResult> {
    const startedAt = Date.now();

    const [conv] = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, params.conversationId), eq(conversations.storeId, params.storeId)))
      .limit(1);

    if (!conv) {
      throw new NotFoundError('Conversation not found in this store');
    }

    const [store] = await this.db
      .select()
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);

    if (!store) throw new NotFoundError('Store not found');

    const mode = (conv.personalityMode || store.mithuMode || 'charming') as MithuMode;
    const detectedLang = detectCustomerLanguage(
      params.customerText,
      conv.detectedLanguage as DetectedLanguage | undefined,
    );

    await this.db
      .update(conversations)
      .set({ detectedLanguage: detectedLang.language, updatedAt: new Date() })
      .where(eq(conversations.id, params.conversationId));

    const [customer] = conv.customerId
      ? await this.db
          .select()
          .from(customers)
          .where(and(eq(customers.id, conv.customerId), eq(customers.storeId, params.storeId)))
          .limit(1)
      : [undefined];

    const [latestOrder] = await this.db
      .select()
      .from(orders)
      .where(
        and(eq(orders.storeId, params.storeId), eq(orders.conversationId, params.conversationId)),
      )
      .orderBy(desc(orders.createdAt))
      .limit(1);

    let orderState: AgentOrderState =
      latestOrder?.status === 'confirmed' || latestOrder?.status === 'fulfilled'
        ? 'COMPLETED'
        : latestOrder?.status === 'cancelled'
          ? 'CANCELLED'
          : 'DRAFT';

    // Create agent_runs record
    const [agentRun] = await this.db
      .insert(agentRuns)
      .values({
        storeId: params.storeId,
        conversationId: params.conversationId,
        model: this.modelName,
        personalityMode: mode,
        status: 'running',
      })
      .returning();

    const agentRunId = agentRun!.id;
    const messageId = randomUUID();
    const toolTrace: ToolCallTraceEntry[] = [];

    this.socketService.emitToConversation(params.conversationId, SOCKET_EVENTS.AGENT_RUN_STARTED, {
      conversationId: params.conversationId,
      agentRunId,
      messageId,
    });

    try {
      const mcpClient = this.getMcpClient();
      if (!mcpClient) {
        throw new Error('MCP Client Manager is not connected');
      }

      const discoveredTools = mcpClient.getDiscoveredTools();
      const functionDeclarations = convertMcpToolsToGeminiDeclarations(discoveredTools);

      // Load latest 16 conversation messages in chronological order
      const historyRowsDesc = await this.db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, params.conversationId))
        .orderBy(desc(messages.createdAt))
        .limit(16);
      const historyRows = [...historyRowsDesc].reverse();

      const contents: Content[] = historyRows.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      }));

      // Ensure latest user message is present at the end if not yet in history
      const lastMsg = historyRows[historyRows.length - 1];
      if (!lastMsg || lastMsg.role !== 'customer' || lastMsg.content !== params.customerText) {
        contents.push({ role: 'user', parts: [{ text: params.customerText }] });
      }

      const currentCart = this.cartService
        ? await this.cartService.getCart({
            storeId: params.storeId,
            conversationId: params.conversationId,
          })
        : null;

      const cartSummary =
        currentCart && currentCart.items.length > 0
          ? currentCart.items
              .map(
                (item) =>
                  `${item.productName} (productId: ${item.productId}) x ${item.quantity} ${item.unit} @ ₹${(item.unitPricePaise / 100).toFixed(2)} [stock: ${item.availableQty}]`,
              )
              .join('; ')
          : null;

      const systemInstruction = buildMithuSystemPrompt({
        mode,
        storeName: store.name,
        language: detectedLang,
        customerContext: customer
          ? {
              id: customer.id,
              name: customer.name,
              nickname: customer.nickname,
              preferredLanguage: customer.preferredLanguage,
            }
          : null,
        orderState,
        activeDraftOrderId:
          currentCart?.orderId ?? (latestOrder?.status === 'draft' ? latestOrder.id : null),
        cartSummary,
      });

      const richMetadata: AssistantRichMetadata = {
        detectedLanguage: detectedLang.language,
      };
      const seenProductIds = new Set<string>();

      let finalReplyText = '';
      let finalizedCheckoutOutput: unknown = null;

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        let stream: Awaited<ReturnType<typeof this.ai.models.generateContentStream>> | undefined;
        let roundText = '';
        const roundFunctionCalls: FunctionCall[] = [];
        const roundModelParts: Part[] = [];
        let streamedAnyToken = false;

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            stream = await this.ai.models.generateContentStream({
              model: this.modelName,
              contents,
              config: {
                systemInstruction,
                temperature: mode === 'professional' ? 0.2 : 0.65,
                tools: functionDeclarations.length > 0 ? [{ functionDeclarations }] : undefined,
              },
            });

            roundText = '';
            roundFunctionCalls.length = 0;
            roundModelParts.length = 0;

            for await (const chunk of stream) {
              const candidateParts = chunk.candidates?.[0]?.content?.parts;
              if (candidateParts && candidateParts.length > 0) {
                for (const part of candidateParts) {
                  if (part.functionCall || part.thought || part.thoughtSignature) {
                    roundModelParts.push(part);
                  }
                }
              }

              if (chunk.text) {
                streamedAnyToken = true;
                roundText += chunk.text;
                this.socketService.emitToConversation(
                  params.conversationId,
                  SOCKET_EVENTS.AGENT_TOKEN,
                  {
                    conversationId: params.conversationId,
                    messageId,
                    delta: chunk.text,
                  },
                );
              }

              if (chunk.functionCalls && chunk.functionCalls.length > 0) {
                roundFunctionCalls.push(...chunk.functionCalls);
              }
            }
            break;
          } catch (streamErr) {
            const errStatus = (streamErr as { status?: number })?.status;
            const isTransient = errStatus === 503 || errStatus === 429;
            if (isTransient && !streamedAnyToken && attempt < 2) {
              await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
              continue;
            }
            throw streamErr;
          }
        }

        if (roundFunctionCalls.length === 0) {
          finalReplyText = roundText.trim();
          break;
        }

        const modelParts: Part[] =
          roundModelParts.length > 0
            ? roundModelParts
            : roundFunctionCalls.map((fc) => ({ functionCall: fc }));
        contents.push({ role: 'model', parts: modelParts });

        const responseParts: Part[] = [];

        for (const call of roundFunctionCalls) {
          const toolName = call.name ?? 'unknown_tool';
          const toolStart = Date.now();
          const serverDomain = mcpClient.getToolServer(toolName) ?? 'inventory';

          try {
            const injectedArgs = injectServerToolContext(
              toolName,
              call.args as Record<string, unknown> | undefined,
              { storeId: params.storeId, conversationId: params.conversationId },
            );

            const toolOutput =
              toolName === 'finalize_checkout' && finalizedCheckoutOutput !== null
                ? finalizedCheckoutOutput
                : await withTimeout(
                    mcpClient.callTool(toolName, injectedArgs),
                    TOOL_TIMEOUT_MS,
                    `MCP tool ${toolName}`,
                  );

            // Update internal order state machine & capture rich UI metadata from real tool outputs
            const pushProductCard = (p: Record<string, unknown>) => {
              const pid = String(p.productId ?? p.id ?? '');
              if (!pid || seenProductIds.has(pid)) return;
              seenProductIds.add(pid);
              const qty = Number(p.quantityOnHand ?? p.availableQty ?? 0);
              const reorderLvl = Number(p.reorderLevel ?? 10);
              const availabilityStatus: 'in_stock' | 'low_stock' | 'out_of_stock' =
                qty <= 0 ? 'out_of_stock' : qty <= reorderLvl ? 'low_stock' : 'in_stock';
              richMetadata.productCards = richMetadata.productCards ?? [];
              richMetadata.productCards.push({
                productId: pid,
                name: String(p.name ?? p.productName ?? ''),
                brand: (p.brand as string | null) ?? null,
                categoryName: (p.categoryName as string | null) ?? null,
                sku: (p.sku as string | null) ?? null,
                packSize: (p.packSize as string | null) ?? null,
                unit: String(p.unit ?? 'packet'),
                pricePaise: Number(p.pricePaise ?? 0),
                quantityOnHand: qty,
                availabilityStatus,
                imageUrl: (p.imageUrl as string | null) ?? null,
                imageUrls: Array.isArray(p.imageUrls) ? (p.imageUrls as string[]) : null,
              });
            };

            if (toolName === 'search_products' && toolOutput && typeof toolOutput === 'object') {
              const found = (toolOutput as { products?: Array<Record<string, unknown>> }).products ?? [];
              for (const p of found) {
                pushProductCard(p);
              }
            } else if (
              (toolName === 'get_product_details' || toolName === 'check_stock') &&
              toolOutput &&
              typeof toolOutput === 'object'
            ) {
              const single = (toolOutput as { product?: Record<string, unknown> }).product ??
                (toolOutput as Record<string, unknown>);
              if (single && (single.productId || single.id) && single.name) {
                pushProductCard(single);
              }
            } else if (toolName === 'find_substitutes') {
              orderState = transitionOrderState(orderState, 'AWAITING_SUBSTITUTION');
              const subs =
                (toolOutput as { substitutes?: Array<Record<string, unknown>> }).substitutes ?? [];
              richMetadata.substituteCards = subs.slice(0, 3).map((s) => ({
                productId: String(s.productId ?? ''),
                name: String(s.name ?? ''),
                packSize: (s.packSize as string | null) ?? null,
                pricePaise: Number(s.pricePaise ?? 0),
                quantityOnHand: Number(s.quantityOnHand ?? 0),
                imageUrl: (s.imageUrl as string | null) ?? null,
                reason: s.reason ? String(s.reason) : undefined,
              }));
            } else if (toolName === 'create_draft_order' || toolName === 'calculate_bill_preview') {
              orderState = transitionOrderState(orderState, 'AWAITING_CONFIRMATION');
              const preview = toolOutput as {
                subtotalPaise?: number;
                taxPaise?: number;
                discountPaise?: number;
                totalPaise?: number;
                items?: Array<Record<string, unknown>>;
              };
              if (typeof preview.totalPaise === 'number' && Array.isArray(preview.items)) {
                richMetadata.billPreview = {
                  subtotalPaise: Number(preview.subtotalPaise ?? 0),
                  taxPaise: Number(preview.taxPaise ?? 0),
                  discountPaise: Number(preview.discountPaise ?? 0),
                  totalPaise: Number(preview.totalPaise ?? 0),
                  items: preview.items.map((it) => ({
                    productId: String(it.productId ?? ''),
                    productName: String(it.productName ?? ''),
                    quantity: Number(it.quantity ?? 1),
                    unit: String(it.unit ?? 'packet'),
                    unitPricePaise: Number(it.unitPricePaise ?? 0),
                    lineTotalPaise: Number(it.lineTotalPaise ?? 0),
                  })),
                };
              }
            } else if (toolName === 'finalize_checkout') {
              finalizedCheckoutOutput = toolOutput;
              orderState = transitionOrderState(orderState, 'CONFIRMED');
              orderState = transitionOrderState(orderState, 'COMPLETED');
              const co = toolOutput as {
                billId?: string;
                billNumber?: string;
                triggeredReorders?: AssistantRichMetadata['triggeredReorders'];
              };
              if (co.billId) {
                richMetadata.finalizedBillId = co.billId;
                richMetadata.finalizedBillNumber = co.billNumber;
              }
              if (Array.isArray(co.triggeredReorders) && co.triggeredReorders.length > 0) {
                richMetadata.triggeredReorders = co.triggeredReorders;
              }
            }

            const durationMs = Date.now() - toolStart;
            toolTrace.push({
              toolName,
              server: serverDomain,
              args: (call.args as Record<string, unknown>) ?? {},
              ok: true,
              durationMs,
              summary: 'ok',
            });

            responseParts.push({
              functionResponse: {
                id: call.id,
                name: toolName,
                response: { output: toolOutput },
              },
            });
          } catch (toolErr) {
            const errMsg = toolErr instanceof Error ? toolErr.message : 'Tool execution failed';
            const durationMs = Date.now() - toolStart;
            toolTrace.push({
              toolName,
              server: serverDomain,
              args: (call.args as Record<string, unknown>) ?? {},
              ok: false,
              durationMs,
              summary: errMsg,
            });

            responseParts.push({
              functionResponse: {
                id: call.id,
                name: toolName,
                response: { error: errMsg },
              },
            });
          }
        }

        contents.push({ role: 'user', parts: responseParts });
      }

      if (!finalReplyText) {
        finalReplyText = getAgentFallbackText(detectedLang.language, 'empty_reply');
      }

      const [savedAssistantMsg] = await this.db
        .insert(messages)
        .values({
          id: messageId,
          storeId: params.storeId,
          conversationId: params.conversationId,
          role: 'assistant',
          content: finalReplyText,
          toolCallsJson: toolTrace,
          metadataJson: richMetadata,
        })
        .returning();

      await this.db
        .update(conversations)
        .set({ lastMessageAt: new Date(), updatedAt: new Date() })
        .where(eq(conversations.id, params.conversationId));

      await this.db
        .update(agentRuns)
        .set({
          status: 'completed',
          latencyMs: Date.now() - startedAt,
          completedAt: new Date(),
        })
        .where(eq(agentRuns.id, agentRunId));

      if (orderState === 'AWAITING_CONFIRMATION' || orderState === 'AWAITING_SUBSTITUTION') {
        this.socketService.emitToConversation(
          params.conversationId,
          SOCKET_EVENTS.AGENT_NEEDS_CONFIRMATION,
          {
            conversationId: params.conversationId,
            agentRunId,
            orderState,
          },
        );
      }

      this.socketService.emitToConversation(
        params.conversationId,
        SOCKET_EVENTS.AGENT_RUN_COMPLETED,
        {
          conversationId: params.conversationId,
          agentRunId,
          messageId: savedAssistantMsg!.id,
          content: savedAssistantMsg!.content,
          orderState,
        },
      );
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
        storeId: params.storeId,
        reason: 'agent_run_completed',
      });

      return {
        agentRunId,
        assistantMessage: {
          id: savedAssistantMsg!.id,
          content: savedAssistantMsg!.content,
          toolCallsJson: toolTrace,
          metadataJson: richMetadata,
          createdAt: savedAssistantMsg!.createdAt,
        },
        orderState,
        detectedLanguage: detectedLang.language,
        usedFallback: false,
      };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown Gemini/Agent error';
      this.logger.error({ err, agentRunId, conversationId: params.conversationId }, 'MithuAgent error');

      await this.db
        .update(agentRuns)
        .set({
          status: 'failed',
          latencyMs: Date.now() - startedAt,
          errorMessage,
          completedAt: new Date(),
        })
        .where(eq(agentRuns.id, agentRunId));

      const fallbackText = getAgentFallbackText(detectedLang.language, 'error');

      const [savedFallback] = await this.db
        .insert(messages)
        .values({
          id: messageId,
          storeId: params.storeId,
          conversationId: params.conversationId,
          role: 'assistant',
          content: fallbackText,
          toolCallsJson: toolTrace,
        })
        .returning();

      this.socketService.emitToConversation(
        params.conversationId,
        SOCKET_EVENTS.AGENT_RUN_ERROR,
        {
          conversationId: params.conversationId,
          agentRunId,
          message: fallbackText,
        },
      );

      return {
        agentRunId,
        assistantMessage: {
          id: savedFallback!.id,
          content: savedFallback!.content,
          toolCallsJson: toolTrace,
          metadataJson: null,
          createdAt: savedFallback!.createdAt,
        },
        orderState,
        detectedLanguage: detectedLang.language,
        usedFallback: true,
      };
    }
  }

  async generatePromoSuggestion(params: {
    storeId: string;
    customerId?: string;
    cartProductIds: string[];
    excludeProductIds: string[];
    currentProductId?: string;
    skipGemini?: boolean;
  }): Promise<{
    product: {
      id: string;
      name: string;
      brand: string | null;
      categoryName: string;
      packSize: string | null;
      unit: string;
      pricePaise: number;
      quantityOnHand: number;
      imageUrl: string | null;
      imageUrls: string[] | null;
    } | null;
    title: string;
    message: string;
    usedFallback: boolean;
    rateLimited: boolean;
  }> {
    const activeRows = await this.db
      .select({
        id: products.id,
        name: products.name,
        brand: products.brand,
        categoryName: productCategories.name,
        packSize: products.packSize,
        unit: products.unit,
        pricePaise: products.pricePaise,
        quantityOnHand: inventory.quantityOnHand,
        imageUrl: products.imageUrl,
        imageUrls: products.imageUrls,
      })
      .from(products)
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(
        and(
          eq(products.storeId, params.storeId),
          eq(products.isActive, true),
          sql`${inventory.quantityOnHand} > 0`,
        ),
      )
      .limit(40);

    const cartSet = new Set(params.cartProductIds);
    const excludeSet = new Set(params.excludeProductIds);
    if (params.currentProductId) excludeSet.add(params.currentProductId);

    let candidates = activeRows.filter((p) => !cartSet.has(p.id) && !excludeSet.has(p.id));
    if (candidates.length === 0) {
      candidates = activeRows.filter(
        (p) => !cartSet.has(p.id) && p.id !== params.currentProductId,
      );
    }
    if (candidates.length === 0) {
      candidates = activeRows.filter((p) => p.id !== params.currentProductId);
    }
    if (candidates.length === 0) {
      return {
        product: null,
        title: "Mithu's little pick 😉",
        message: 'Everything in your cart looks great!',
        usedFallback: true,
        rateLimited: false,
      };
    }

    const recentHistory = params.customerId
      ? await this.db
          .select({
            productId: products.id,
            name: products.name,
            purchaseCount: customerPurchaseHistory.purchaseCount,
          })
          .from(customerPurchaseHistory)
          .innerJoin(products, eq(customerPurchaseHistory.productId, products.id))
          .where(
            and(
              eq(customerPurchaseHistory.storeId, params.storeId),
              eq(customerPurchaseHistory.customerId, params.customerId),
            ),
          )
          .orderBy(desc(customerPurchaseHistory.lastPurchasedAt))
          .limit(5)
      : [];

    const fallbackMessages = [
      "Not saying you need this... but your taste buds might disagree 😉",
      'I found something that could make your snack break a little sweeter.',
      "Your cart deserves a little extra attention, don't you think?",
      "One little treat? I promise I won't judge 😉",
      "This one caught my eye. Maybe it'll catch yours too!",
      'Your usual favourite is waiting. Shall we make it a regular?',
    ];

    const fallbackProduct = candidates[0]!;
    const fallbackMsg =
      fallbackMessages[(candidates.length + excludeSet.size) % fallbackMessages.length]!;

    const allowGemini = !params.skipGemini && process.env.NODE_ENV !== 'test';
    if (!allowGemini) {
      return {
        product: fallbackProduct,
        title: "Mithu's little pick 😉",
        message: fallbackMsg,
        usedFallback: true,
        rateLimited: false,
      };
    }

    const candidateSummary = candidates
      .slice(0, 15)
      .map(
        (c) =>
          `id=${c.id} | name=${c.name}${c.packSize ? ` (${c.packSize})` : ''} | category=${c.categoryName} | price=₹${(c.pricePaise / 100).toFixed(0)} | stock=${c.quantityOnHand}`,
      )
      .join('\n');

    const historyNote =
      recentHistory.length > 0
        ? `Customer's recent purchases: ${recentHistory.map((h) => `${h.name} (${h.purchaseCount}×)`).join(', ')}.`
        : 'No prior purchase history.';

    const prompt = `You are Mithu, a charming, playful, respectful neighbourhood kirana assistant.
Pick ONE product from the CANDIDATES list below and write a short, charming, slightly flirty English promotional notification.
RULES:
- Output ONLY valid JSON: {"productId":"<uuid>","title":"<short 2-5 word title>","message":"<1 charming English sentence>"}
- English ONLY. Playful, witty, respectful, never sexual or pushy.
- "productId" MUST be copied verbatim from CANDIDATES. Never invent IDs, names, or prices.
${historyNote}
CANDIDATES:
${candidateSummary}`;

    try {
      const resp = await this.ai.models.generateContent({
        model: this.modelName,
        contents: prompt,
        config: {
          temperature: 0.75,
          responseMimeType: 'application/json',
        },
      });
      const raw = resp.text?.trim();
      if (raw) {
        const parsed = JSON.parse(raw) as {
          productId?: string;
          title?: string;
          message?: string;
        };
        const matched = candidates.find((c) => c.id === parsed.productId);
        if (matched && parsed.message?.trim()) {
          return {
            product: matched,
            title: parsed.title?.trim() || "Mithu's little pick 😉",
            message: parsed.message.trim(),
            usedFallback: false,
            rateLimited: false,
          };
        }
      }
      return {
        product: fallbackProduct,
        title: "Mithu's little pick 😉",
        message: fallbackMsg,
        usedFallback: true,
        rateLimited: false,
      };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const isRateLimit =
        status === 429 ||
        (err instanceof Error && /429|quota|rate.?limit/i.test(err.message));
      this.logger.warn(
        { err, storeId: params.storeId, isRateLimit },
        'Promo suggestion Gemini call fell back safely',
      );
      return {
        product: fallbackProduct,
        title: "Mithu's little pick 😉",
        message: fallbackMsg,
        usedFallback: true,
        rateLimited: isRateLimit,
      };
    }
  }
}
