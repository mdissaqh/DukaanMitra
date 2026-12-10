import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, stores } from '@dukaanmitra/database';
import { buildApp } from '../src/app.js';
import { McpClientManager } from '../src/mcp/client/manager.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('Real 4-Server Streamable HTTP MCP Integration', () => {
  let app: FastifyInstance;
  let mcpClient: McpClientManager;
  let baseUrl: string;
  let storeId: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral port');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.slug, 'sharma-kirana'))
      .limit(1);
    if (!store) throw new Error('Seed store sharma-kirana not found');
    storeId = store.id;

    mcpClient = new McpClientManager(baseUrl, app.env.SESSION_SECRET);
    await mcpClient.connectAll();
  });

  afterAll(async () => {
    await mcpClient?.close();
    await app?.close();
  });

  it('blocks direct unauthenticated browser/external calls to MCP endpoints', async () => {
    const res = await fetch(`${baseUrl}/mcp/inventory`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(403);
  });

  it('discovers all 38 tools across the 4 isolated MCP servers', () => {
    const tools = mcpClient.getDiscoveredTools();
    expect(tools.length).toBe(38);

    const byServer = tools.reduce<Record<string, number>>((acc, t) => {
      acc[t.server] = (acc[t.server] ?? 0) + 1;
      return acc;
    }, {});

    expect(byServer).toEqual({
      inventory: 10,
      billing: 8,
      memory: 9,
      supplier: 11,
    });
  });

  it('executes end-to-end Hinglish customer order, checkout, idempotency, void & supplier draft via real MCP', async () => {
    // 1. Search products (including casual Hinglish / typo)
    const maggiSearch = await mcpClient.callTool<{
      products: Array<{ productId: string; name: string; quantityOnHand: number; pricePaise: number }>;
    }>('search_products', { storeId, query: 'maggie' });
    expect(maggiSearch.products.length).toBeGreaterThan(0);
    const maggi = maggiSearch.products.find((p) => p.name.includes('Maggi'))!;
    expect(maggi).toBeDefined();
    const initialMaggiStock = maggi.quantityOnHand;

    // 2. Identify Rohan Sharma & recall his usual biscuit
    const custSearch = await mcpClient.callTool<{
      customers: Array<{ id: string; name: string }>;
    }>('search_customers', { storeId, query: 'Rohan' });
    const rohan = custSearch.customers[0]!;
    expect(rohan.name).toBe('Rohan Sharma');

    const lastBiscuit = await mcpClient.callTool<{
      found: boolean;
      bestMatch: { productId: string; productName: string } | null;
    }>('get_last_purchased_product', {
      storeId,
      customerId: rohan.id,
      query: 'biscuit',
    });
    expect(lastBiscuit.found).toBe(true);
    expect(lastBiscuit.bestMatch?.productName).toContain('Parle-G Gold');

    // 3. Find substitutes for Parle-G Gold
    const subs = await mcpClient.callTool<{
      substitutes: Array<{ productId: string; name: string }>;
    }>('find_substitutes', {
      storeId,
      productId: lastBiscuit.bestMatch!.productId,
      requestedQty: 1,
    });
    expect(subs.substitutes.some((s) => s.name.includes('Marie Gold'))).toBe(true);

    // 4. Check stock & calculate bill preview
    const stockCheck = await mcpClient.callTool<{
      items: Array<{ status: string; availableQty: number }>;
    }>('check_stock', {
      storeId,
      items: [{ productId: maggi.productId, requestedQty: 2 }],
    });
    expect(stockCheck.items[0]?.status).toBe('available');

    const preview = await mcpClient.callTool<{
      subtotalPaise: number;
      taxPaise: number;
      totalPaise: number;
    }>('calculate_bill_preview', {
      storeId,
      items: [{ productId: maggi.productId, quantity: 2 }],
    });
    expect(preview.subtotalPaise).toBe(maggi.pricePaise * 2);
    expect(preview.totalPaise).toBeGreaterThan(preview.subtotalPaise);

    // 5. Create draft order (stock must NOT change yet)
    const draft = await mcpClient.callTool<{ orderId: string; status: string }>(
      'create_draft_order',
      {
        storeId,
        customerId: rohan.id,
        items: [{ productId: maggi.productId, quantity: 2 }],
      },
    );
    expect(draft.status).toBe('draft');

    const afterDraftStock = await mcpClient.callTool<{
      product: { quantityOnHand: number };
    }>('get_product_details', { storeId, productId: maggi.productId });
    expect(afterDraftStock.product.quantityOnHand).toBe(initialMaggiStock);

    // 6. Finalize checkout + verify idempotent replay
    const idemKey = `test-checkout-${randomUUID()}`;
    const checkout1 = await mcpClient.callTool<{
      billId: string;
      billNumber: string;
      totalPaise: number;
      status: string;
    }>('finalize_checkout', {
      storeId,
      orderId: draft.orderId,
      customerConfirmed: true,
      paymentMethod: 'upi',
      idempotencyKey: idemKey,
    });
    expect(checkout1.status).toBe('confirmed');
    expect(checkout1.totalPaise).toBe(preview.totalPaise);

    // Replay with same idempotencyKey -> same bill, no extra stock deduction
    const checkout2 = await mcpClient.callTool<{ billId: string; billNumber: string }>(
      'finalize_checkout',
      {
        storeId,
        orderId: draft.orderId,
        customerConfirmed: true,
        paymentMethod: 'upi',
        idempotencyKey: idemKey,
      },
    );
    expect(checkout2.billId).toBe(checkout1.billId);

    const afterCheckoutStock = await mcpClient.callTool<{
      product: { quantityOnHand: number };
    }>('get_product_details', { storeId, productId: maggi.productId });
    expect(afterCheckoutStock.product.quantityOnHand).toBe(initialMaggiStock - 2);

    // 7. Void the test bill as owner & restore stock so seed state remains clean
    const voided = await mcpClient.callTool<{ status: string; stockRestored: boolean }>(
      'void_bill',
      {
        storeId,
        billId: checkout1.billId,
        reason: 'Automated MCP integration test cleanup',
        restoreStock: true,
        actorId: 'test-owner',
        actorRole: 'owner',
      },
    );
    expect(voided.status).toBe('voided');
    expect(voided.stockRestored).toBe(true);

    const afterVoidStock = await mcpClient.callTool<{
      product: { quantityOnHand: number };
    }>('get_product_details', { storeId, productId: maggi.productId });
    expect(afterVoidStock.product.quantityOnHand).toBe(initialMaggiStock);

    // 8. Supplier stock requirements & Hinglish reorder draft
    const reqs = await mcpClient.callTool<{
      requirements: Array<{
        supplierId: string;
        productId: string;
        suggestedOrderQty: number;
      }>;
    }>('get_supplier_stock_requirements', { storeId });
    expect(reqs.requirements.length).toBeGreaterThan(0);

    const firstReq = reqs.requirements[0]!;
    const msgDraft = await mcpClient.callTool<{ draftBody: string; mode: string }>(
      'draft_reorder_message',
      {
        storeId,
        supplierId: firstReq.supplierId,
        items: [{ productId: firstReq.productId, quantity: firstReq.suggestedOrderQty }],
        language: 'hinglish',
      },
    );
    expect(msgDraft.mode).toBe('draft_only');
    expect(msgDraft.draftBody).toContain('Namaste');
  });
});
