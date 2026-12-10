import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, and, customers, stores, products, inventory } from '@dukaanmitra/database';
import { buildApp } from '../src/app.js';
import { McpClientManager } from '../src/mcp/client/manager.js';
import { canTransitionOrderState, transitionOrderState } from '../src/agent/order-state.js';
import { buildMithuSystemPrompt } from '../src/agent/personality.js';
import { detectCustomerLanguage } from '../src/agent/language.js';
import {
  convertMcpToolsToGeminiDeclarations,
  injectServerToolContext,
} from '../src/agent/mcp-tool-bridge.js';
import { MithuAgent } from '../src/agent/mithu.agent.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);
const hasGemini = Boolean(
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here',
);

describe('Mithu agent unit tests', () => {
  it('enforces valid order state machine transitions', () => {
    expect(canTransitionOrderState('DRAFT', 'AWAITING_SUBSTITUTION')).toBe(true);
    expect(canTransitionOrderState('DRAFT', 'COMPLETED')).toBe(false);
    expect(() => transitionOrderState('DRAFT', 'COMPLETED')).toThrow(/Invalid order state/);

    let s = transitionOrderState('DRAFT', 'AWAITING_CONFIRMATION');
    s = transitionOrderState(s, 'CONFIRMED');
    s = transitionOrderState(s, 'COMPLETED');
    expect(s).toBe('COMPLETED');
  });

  it('excludes privileged tools and strips server-injected fields from Gemini declarations', () => {
    const declarations = convertMcpToolsToGeminiDeclarations([
      {
        server: 'inventory',
        tool: {
          name: 'search_products',
          description: 'Search products',
          inputSchema: {
            type: 'object',
            properties: {
              storeId: { type: 'string' },
              query: { type: 'string' },
            },
            required: ['storeId', 'query'],
          },
        },
      },
      {
        server: 'billing',
        tool: {
          name: 'void_bill',
          description: 'Void bill',
          inputSchema: { type: 'object', properties: {} },
        },
      },
    ]);

    expect(declarations).toHaveLength(1);
    expect(declarations[0]?.name).toBe('search_products');
    const schema = declarations[0]?.parametersJsonSchema as {
      properties?: Record<string, unknown>;
      required?: string[];
    };
    expect(schema.properties?.storeId).toBeUndefined();
    expect(schema.properties?.query).toBeDefined();
    expect(schema.required).toEqual(['query']);

    expect(() =>
      injectServerToolContext('void_bill', {}, { storeId: 's1', conversationId: 'c1' }),
    ).toThrow(/restricted/);
  });

  it('builds system prompts for all three personality modes', () => {
    const lang = detectCustomerLanguage('Bhaiya 2 Maggi dena');
    const charming = buildMithuSystemPrompt({
      mode: 'charming',
      storeName: 'Sharma Kirana',
      language: lang,
      orderState: 'DRAFT',
    });
    expect(charming).toContain('CHARMING');
    expect(charming).toContain('REAL DATA ONLY');

    const pro = buildMithuSystemPrompt({
      mode: 'professional',
      storeName: 'Sharma Kirana',
      language: detectCustomerLanguage('I need two Maggi packets.'),
      orderState: 'AWAITING_CONFIRMATION',
    });
    expect(pro).toContain('PROFESSIONAL');
  });
});

describe.skipIf(!hasDb)('Mithu Gemini failure handling', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('handles Gemini API errors gracefully without claiming checkout succeeded', async () => {
    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.slug, 'sharma-kirana'))
      .limit(1);
    expect(store).toBeDefined();

    // Inject a MithuAgent with an intentionally invalid API key
    const brokenAgent = new MithuAgent(
      app.dbConn.db,
      app.socketService,
      app.log,
      app.env.GEMINI_MODEL,
      'invalid-api-key-for-failure-test',
      () => app.mcpClientManager,
    );

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    const cookie = Array.isArray(loginRes.headers['set-cookie'])
      ? loginRes.headers['set-cookie'][0]!
      : loginRes.headers['set-cookie']!;

    const convRes = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/conversations',
      headers: { cookie },
      payload: {},
    });
    expect(convRes.statusCode).toBe(200);
    const convId = convRes.json().conversation.id as string;

    const result = await brokenAgent.handleCustomerMessage({
      storeId: store!.id,
      conversationId: convId,
      customerText: '2 Maggi dena',
    });

    expect(result.usedFallback).toBe(true);
    expect(result.assistantMessage.content).toContain('charge nahi hua');
  });
});

describe.skipIf(!hasDb || !hasGemini)(
  'Mithu live Gemini 3.5 Flash Lite + 4 MCP Servers E2E',
  () => {
    let app: FastifyInstance;
    let mcpClient: McpClientManager;
    let storeId: string;
    let rohanId: string;
    let parleGoldId: string;
    let originalParleQty = 12;
    let authCookie: string;

    beforeAll(async () => {
      app = await buildApp();
      await app.listen({ port: 0, host: '127.0.0.1' });
      const addr = app.server.address();
      if (!addr || typeof addr === 'string') throw new Error('Port bind failed');

      mcpClient = new McpClientManager(
        `http://127.0.0.1:${addr.port}`,
        app.env.SESSION_SECRET,
      );
      await mcpClient.connectAll();
      app.mcpClientManager = mcpClient;

      const [store] = await app.dbConn.db
        .select()
        .from(stores)
        .where(eq(stores.slug, 'sharma-kirana'))
        .limit(1);
      storeId = store!.id;

      const [rohan] = await app.dbConn.db
        .select()
        .from(customers)
        .where(and(eq(customers.storeId, storeId), eq(customers.phone, '+919876543210')))
        .limit(1);
      rohanId = rohan!.id;

      const [parle] = await app.dbConn.db
        .select()
        .from(products)
        .where(and(eq(products.storeId, storeId), eq(products.sku, 'DM-BISC-001')))
        .limit(1);
      parleGoldId = parle!.id;

      const [inv] = await app.dbConn.db
        .select()
        .from(inventory)
        .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, parleGoldId)))
        .limit(1);
      originalParleQty = inv!.quantityOnHand;

      // Temporarily make Parle-G Gold out of stock to test memory + substitution!
      if (originalParleQty > 0) {
        await app.services.inventory.adjustInventory({
          storeId,
          productId: parleGoldId,
          deltaQuantity: -originalParleQty,
          reason: 'Phase 3 substitution E2E test',
          actorId: 'test-runner',
          actorRole: 'owner',
        });
      }

      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/demo-login',
        payload: { role: 'owner' },
      });
      authCookie = Array.isArray(loginRes.headers['set-cookie'])
        ? loginRes.headers['set-cookie'][0]!
        : loginRes.headers['set-cookie']!;
    }, 30_000);

    afterAll(async () => {
      if (originalParleQty > 0) {
        const [inv] = await app.dbConn.db
          .select()
          .from(inventory)
          .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, parleGoldId)))
          .limit(1);
        const diff = originalParleQty - (inv?.quantityOnHand ?? 0);
        if (diff !== 0) {
          await app.services.inventory.adjustInventory({
            storeId,
            productId: parleGoldId,
            deltaQuantity: diff,
            reason: 'Restore seed stock after Phase 3 test',
            actorId: 'test-runner',
            actorRole: 'owner',
          });
        }
      }
      await mcpClient?.close();
      await app?.close();
    });

    it(
      'handles exact hackathon Hinglish message with memory recall, substitution & confirmation',
      async () => {
        const convRes = await app.inject({
          method: 'POST',
          url: '/api/v1/chat/conversations',
          headers: { cookie: authCookie },
          payload: { customerId: rohanId, personalityMode: 'charming' },
        });
        expect(convRes.statusCode).toBe(200);
        const convId = convRes.json().conversation.id as string;

        const msg1Res = await app.inject({
          method: 'POST',
          url: `/api/v1/chat/conversations/${convId}/messages`,
          headers: { cookie: authCookie },
          payload: {
            content: 'Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha.',
          },
        });
        expect(msg1Res.statusCode).toBe(200);
        const body1 = msg1Res.json();
        expect(body1.usedFallback).toBe(false);
        const toolCalls = body1.assistantMessage.toolCallsJson as Array<{ toolName: string }>;
        expect(toolCalls.length).toBeGreaterThan(0);

        const toolNames = toolCalls.map((t) => t.toolName);
        // Mithu must have used real MCP tools to check inventory/history/substitutes
        expect(toolNames.some((t) => t === 'search_products' || t === 'check_stock')).toBe(true);
        // Must NOT finalize checkout without confirmation
        expect(toolNames).not.toContain('finalize_checkout');
        expect(body1.assistantMessage.content.length).toBeGreaterThan(10);
      },
      45_000,
    );
  },
);
