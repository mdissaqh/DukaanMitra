import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { desc, eq, toolExecutionLogs, type Database } from '@dukaanmitra/database';
import { SOCKET_EVENTS, type McpServerDomain } from '@dukaanmitra/shared';
import type { SocketService } from '../realtime/socket.js';

export interface ToolExecutionContext {
  storeId: string;
  agentRunId?: string;
  conversationId?: string;
  correlationId?: string;
  server: McpServerDomain;
  toolName: string;
  inputSummary: Record<string, unknown>;
}

const REDACTED_KEYS = new Set(['password', 'token', 'secret', 'apiKey', 'geminiApiKey', 'cookie']);

export function sanitizeSummary(value: unknown, depth = 0): unknown {
  if (depth > 3) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 160 ? `${value.slice(0, 157)}...` : value;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeSummary(item, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(k)) {
      out[k] = '[REDACTED]';
    } else if (k === 'phone' && typeof v === 'string' && v.length > 4) {
      out[k] = `***${v.slice(-4)}`;
    } else {
      out[k] = sanitizeSummary(v, depth + 1);
    }
  }
  return out;
}

const TOOL_REASON_LABELS: Record<string, string> = {
  search_products: 'Searching store catalog & Hinglish aliases',
  get_product_details: 'Reading exact product price & pack details',
  check_stock: 'Verifying live inventory availability',
  list_low_stock_products: 'Checking low-stock threshold items',
  find_substitutes: 'Finding in-stock alternative products',
  adjust_inventory: 'Recording authorized stock adjustment',
  get_inventory_summary: 'Aggregating inventory health metrics',
  calculate_bill_preview: 'Calculating deterministic INR bill totals',
  create_draft_order: 'Preparing draft order without deducting stock',
  finalize_checkout: 'Confirming order, locking stock & generating bill',
  get_bill: 'Retrieving persisted bill breakdown',
  get_order_details: 'Checking order status & line items',
  void_bill: 'Voiding bill & restoring stock',
  search_customers: 'Identifying customer in store directory',
  get_customer_profile: 'Loading customer profile',
  get_purchase_history: 'Checking customer purchase history',
  get_recent_purchases: 'Fetching customer frequent purchases',
  get_customer_preferences: 'Reading saved customer preferences',
  update_customer_preference: 'Saving customer preference to memory',
  get_last_purchased_product: 'Recalling previously bought item from memory',
  list_suppliers: 'Listing active wholesale suppliers',
  get_supplier_details: 'Reading supplier contact details',
  get_supplier_products: 'Checking supplier product catalog',
  get_supplier_stock_requirements: 'Matching low-stock items to suppliers',
  draft_reorder_message: 'Drafting WhatsApp reorder message',
  create_purchase_order_draft: 'Saving purchase order draft',
  get_purchase_order: 'Reading purchase order details',
  mark_reorder_sent: 'Recording confirmed reorder dispatch',
};

export class McpObservabilityService {
  constructor(
    private readonly db: Database,
    private readonly socketService: SocketService,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async track<T>(
    ctx: ToolExecutionContext,
    summarizeOutput: (result: T) => Record<string, unknown>,
    fn: () => Promise<T>,
  ): Promise<T> {
    const callId = randomUUID();
    const correlationId = ctx.correlationId ?? callId;
    const startedAt = Date.now();
    const safeInput = sanitizeSummary(ctx.inputSummary) as Record<string, unknown>;
    const reason = TOOL_REASON_LABELS[ctx.toolName] ?? `Executing ${ctx.toolName}`;

    if (ctx.conversationId) {
      this.socketService.emitToConversation(
        ctx.conversationId,
        SOCKET_EVENTS.AGENT_TOOL_START,
        {
          conversationId: ctx.conversationId,
          server: ctx.server,
          tool: ctx.toolName,
          callId,
          reason,
          inputSummary: safeInput,
        },
        correlationId,
      );
    }

    try {
      const result = await fn();
      const durationMs = Date.now() - startedAt;
      const safeOutput = sanitizeSummary(summarizeOutput(result)) as Record<string, unknown>;

      await this.db.insert(toolExecutionLogs).values({
        storeId: ctx.storeId,
        agentRunId: ctx.agentRunId ?? null,
        mcpServer: ctx.server,
        toolName: ctx.toolName,
        inputJson: { correlationId, ...safeInput },
        outputJson: safeOutput,
        ok: true,
        durationMs,
      });

      if (ctx.conversationId) {
        this.socketService.emitToConversation(
          ctx.conversationId,
          SOCKET_EVENTS.AGENT_TOOL_RESULT,
          {
            conversationId: ctx.conversationId,
            server: ctx.server,
            tool: ctx.toolName,
            callId,
            durationMs,
            summary: JSON.stringify(safeOutput).slice(0, 120),
            outputSummary: safeOutput,
            ok: true,
          },
          correlationId,
        );
      }

      this.logger.info(
        { correlationId, server: ctx.server, tool: ctx.toolName, durationMs, ok: true },
        'MCP tool executed',
      );

      return result;
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const errorMessage = err instanceof Error ? err.message : 'Unknown MCP tool error';

      await this.db.insert(toolExecutionLogs).values({
        storeId: ctx.storeId,
        agentRunId: ctx.agentRunId ?? null,
        mcpServer: ctx.server,
        toolName: ctx.toolName,
        inputJson: { correlationId, ...safeInput },
        outputJson: null,
        ok: false,
        durationMs,
        errorMessage,
      });

      if (ctx.conversationId) {
        this.socketService.emitToConversation(
          ctx.conversationId,
          SOCKET_EVENTS.AGENT_TOOL_RESULT,
          {
            conversationId: ctx.conversationId,
            server: ctx.server,
            tool: ctx.toolName,
            callId,
            durationMs,
            summary: errorMessage,
            errorMessage,
            ok: false,
          },
          correlationId,
        );
      }

      this.logger.error(
        { correlationId, server: ctx.server, tool: ctx.toolName, durationMs, err },
        'MCP tool execution failed',
      );

      throw err;
    }
  }

  async listRecentActivity(storeId: string, limit = 50) {
    return this.db
      .select()
      .from(toolExecutionLogs)
      .where(eq(toolExecutionLogs.storeId, storeId))
      .orderBy(desc(toolExecutionLogs.createdAt))
      .limit(limit);
  }
}
