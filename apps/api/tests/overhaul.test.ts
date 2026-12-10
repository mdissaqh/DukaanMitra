import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, and, stores, products, inventory, purchaseOrders } from '@dukaanmitra/database';
import { buildApp } from '../src/app.js';
import { McpClientManager } from '../src/mcp/client/manager.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('Overhaul Verification: Images, PDF Billing & Auto-Reorder (Tests B, C, E)', () => {
  let app: FastifyInstance;
  let mcpClient: McpClientManager;
  let storeId: string;
  let authCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') throw new Error('Port bind failed');

    mcpClient = new McpClientManager(`http://127.0.0.1:${addr.port}`, app.env.SESSION_SECRET);
    await mcpClient.connectAll();
    app.mcpClientManager = mcpClient;

    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.slug, 'sharma-kirana'))
      .limit(1);
    storeId = store!.id;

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
    await mcpClient?.close();
    await app?.close();
  });

  it('TEST B: caches and serves product image URLs via ProductImageService', async () => {
    const [maggi] = await app.dbConn.db
      .select()
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.sku, 'DM-NOOD-001')))
      .limit(1);

    await app.services.images.setManualProductImage({
      storeId,
      productId: maggi!.id,
      imageUrl: 'https://images.openfoodfacts.org/images/products/890/105/800/0183/front_en.jpg',
    });

    const resolved = await app.services.images.resolveProductImage({
      storeId,
      productId: maggi!.id,
    });
    expect(resolved.cached).toBe(true);
    expect(resolved.imageUrl).toContain('openfoodfacts.org');
  });

  it('TEST C & E: checkout generates downloadable PDF invoice AND triggers automated supplier PO on low stock', async () => {
    // Use Maggi (DM-NOOD-001) which has a preferred supplier in seed data
    const [maggi] = await app.dbConn.db
      .select()
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.sku, 'DM-NOOD-001')))
      .limit(1);

    const [inv] = await app.dbConn.db
      .select()
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggi!.id)))
      .limit(1);
    const originalQty = inv!.quantityOnHand;
    const reorderLevel = inv!.reorderLevel;

    // Cancel any existing open POs for Maggi so auto-reorder triggers cleanly
    const existingPos = await app.dbConn.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.storeId, storeId));
    for (const po of existingPos) {
      const items = Array.isArray(po.itemsJson)
        ? (po.itemsJson as Array<{ productId?: string }>)
        : [];
      if (items.some((i) => i.productId === maggi!.id)) {
        await app.dbConn.db
          .update(purchaseOrders)
          .set({ status: 'cancelled' })
          .where(eq(purchaseOrders.id, po.id));
      }
    }

    // Set Maggi stock to 5 so buying 2 drops available_stock to 3 (< 5 threshold)
    await app.services.inventory.adjustInventory({
      storeId,
      productId: maggi!.id,
      deltaQuantity: 5 - originalQty,
      reason: 'Phase 6 auto-reorder test setup',
      actorId: 'test-runner',
      actorRole: 'owner',
    });

    let createdBillId = '';
    try {
      const checkout = (await app.services.billing.finalizeCheckout({
        storeId,
        items: [{ productId: maggi!.id, quantity: 2 }],
        customerConfirmed: true,
        paymentMethod: 'upi',
        idempotencyKey: `overhaul-test-${randomUUID()}`,
      })) as {
        billId: string;
        billNumber: string;
        triggeredReorders?: Array<{
          purchaseOrderId: string;
          poNumber: string;
          status: string;
          deliveryMode: string;
        }>;
      };

      createdBillId = checkout.billId;

      // TEST C: Download genuine PDF invoice
      const pdfRes = await app.inject({
        method: 'GET',
        url: `/api/v1/bills/${checkout.billId}/pdf`,
        headers: { cookie: authCookie },
      });
      expect(pdfRes.statusCode).toBe(200);
      expect(pdfRes.headers['content-type']).toBe('application/pdf');
      expect(pdfRes.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

      // TEST E: Verify automated supplier PO was created & NOT falsely marked sent externally
      expect(Array.isArray(checkout.triggeredReorders)).toBe(true);
      expect(checkout.triggeredReorders!.length).toBeGreaterThan(0);
      const poInfo = checkout.triggeredReorders![0]!;
      expect(poInfo.status).toBe('AWAITING_SUPPLIER_APPROVAL');
      expect(poInfo.deliveryMode).toBe('draft_simulation');

      const [poRow] = await app.dbConn.db
        .select()
        .from(purchaseOrders)
        .where(eq(purchaseOrders.id, poInfo.purchaseOrderId))
        .limit(1);
      expect(poRow?.triggerSource).toBe('auto_low_stock');
      expect(Array.isArray(poRow?.workflowTraceJson)).toBe(true);
    } finally {
      if (createdBillId) {
        await app.services.billing.voidBill({
          storeId,
          billId: createdBillId,
          reason: 'Phase 6 test cleanup',
          restoreStock: true,
          actorId: 'test-runner',
          actorRole: 'owner',
        });
      }
      const [curInv] = await app.dbConn.db
        .select()
        .from(inventory)
        .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggi!.id)))
        .limit(1);
      const diff = originalQty - curInv!.quantityOnHand;
      if (diff !== 0) {
        await app.services.inventory.adjustInventory({
          storeId,
          productId: maggi!.id,
          deltaQuantity: diff,
          reason: 'Restore Maggi stock after Phase 6 test',
          actorId: 'test-runner',
          actorRole: 'owner',
        });
      }
    }
  });
});
