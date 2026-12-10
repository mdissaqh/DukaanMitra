import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  and,
  eq,
  customers,
  inventory,
  products,
  purchaseOrders,
  stores,
  supplierProducts,
} from '@dukaanmitra/database';
import { buildApp } from '../src/app.js';
import { detectCustomerLanguage } from '../src/agent/language.js';
import { computeSupplierDecisionOutcome } from '../src/agent/supplier.agent.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('Major Upgrade Verification: Multilingual, Threshold < 10 & AI-to-AI Reordering', () => {
  let app: FastifyInstance;
  let storeId: string;

  beforeAll(async () => {
    app = await buildApp({ env: undefined });
    await app.ready();
    const [store] = await app.dbConn.db.select().from(stores).limit(1);
    storeId = store!.id;
  });

  afterAll(async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    const cookieHeader = loginRes.headers['set-cookie'];
    const cookie = Array.isArray(cookieHeader) ? cookieHeader[0]!.split(';')[0]! : String(cookieHeader).split(';')[0]!;
    const allCustomers = await app.services.customer.searchCustomers({ storeId, query: 'Aarav' });
    const aarav = allCustomers.find((c) => c.name.includes('Aarav'));
    if (aarav) {
      await app.dbConn.db.execute(
        `DELETE FROM bill_items WHERE bill_id IN (SELECT id FROM bills WHERE order_id IN (SELECT id FROM orders WHERE customer_id = '${aarav.id}'))`,
      );
      await app.dbConn.db.execute(
        `DELETE FROM bills WHERE order_id IN (SELECT id FROM orders WHERE customer_id = '${aarav.id}')`,
      );
      await app.dbConn.db.execute(
        `DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_id = '${aarav.id}')`,
      );
      await app.dbConn.db.execute(`DELETE FROM orders WHERE customer_id = '${aarav.id}'`);
    }
    // Restore demo state cleanly
    await app.inject({ method: 'POST', url: '/api/v1/demo/reset', headers: { cookie } });
    await app.close();
  });

  it('Test A: detects English, Hinglish, Hindi, Kannada, neutral confirmations & switches accurately', () => {
    expect(detectCustomerLanguage('I need 2 Maggi packets').language).toBe('english');
    expect(detectCustomerLanguage('Bhaiya, I need two Maggi packets').language).toBe('english');
    expect(detectCustomerLanguage('Bhaiya 2 Maggi dena').language).toBe('hinglish');
    expect(detectCustomerLanguage('Mujhe do Maggi chahiye').language).toBe('hinglish');
    expect(detectCustomerLanguage('मुझे दो मैगी चाहिए').language).toBe('hindi');
    expect(detectCustomerLanguage('ನನಗೆ ಎರಡು ಮ್ಯಾಗಿ ಬೇಕು').language).toBe('kannada');
    expect(detectCustomerLanguage('ನನಗೆ ಒಂದು ಲೀಟರ್ ಹಾಲು ಬೇಕು').language).toBe('kannada');

    // Neutral confirmation preserves previous language
    expect(detectCustomerLanguage('ok', 'kannada').language).toBe('kannada');
    expect(detectCustomerLanguage('yes', 'hinglish').language).toBe('hinglish');

    // Mid-conversation switch from English to Kannada
    expect(detectCustomerLanguage('ನನಗೆ ಎರಡು ಮ್ಯಾಗಿ ಬೇಕು', 'english').language).toBe('kannada');
  });

  it('Test C & D & E: threshold < 10 triggers autonomous Store->Supplier AI negotiation (APPROVED, PARTIAL, REJECTED)', async () => {
    // Find a seeded active product with a preferred supplier
    const [row] = await app.dbConn.db
      .select({
        productId: products.id,
        productName: products.name,
        supplierId: supplierProducts.supplierId,
      })
      .from(products)
      .innerJoin(supplierProducts, eq(supplierProducts.productId, products.id))
      .where(and(eq(products.storeId, storeId), eq(supplierProducts.isPreferred, true)))
      .limit(1);

    expect(row).toBeDefined();
    const productId = row!.productId;
    const supplierId = row!.supplierId;

    // Clean any open POs for this product first
    await app.dbConn.db
      .update(purchaseOrders)
      .set({ status: 'RECEIVED' })
      .where(eq(purchaseOrders.storeId, storeId));

    // Stock 11 -> no reorder
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 11 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)));
    const res11 = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [productId],
    });
    expect(res11.length).toBe(0);

    // Stock 10 -> no reorder
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 10 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)));
    const res10 = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [productId],
    });
    expect(res10.length).toBe(0);

    // Set supplier availableQuantity = 12 to test PARTIALLY_APPROVED when requesting >= 16
    await app.dbConn.db
      .update(supplierProducts)
      .set({ availableQuantity: 12, maxSupplyQuantity: 100, isActive: true })
      .where(
        and(
          eq(supplierProducts.storeId, storeId),
          eq(supplierProducts.supplierId, supplierId),
          eq(supplierProducts.productId, productId),
        ),
      );

    // Stock 9 -> triggers reorder & AI Supplier Agent partial approval (12 units) + auto-receive
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 9, targetStockQty: 25 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)));
    const res9 = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [productId],
      awaitSupplierAgent: true,
    });
    expect(res9.length).toBe(1);
    expect(res9[0]!.triggered).toBe(true);
    expect(res9[0]!.approvedQty).toBe(12);
    expect(res9[0]!.status).toBe('RECEIVED');
    expect((res9[0]!.communication ?? []).length).toBeGreaterThanOrEqual(3);

    // Verify store inventory increased by exactly 12 (9 + 12 = 21)
    const [invAfter] = await app.dbConn.db
      .select({ quantityOnHand: inventory.quantityOnHand })
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)))
      .limit(1);
    expect(invAfter!.quantityOnHand).toBe(21);

    // Test REJECTED when supplier has 0 availableQuantity
    await app.dbConn.db
      .update(supplierProducts)
      .set({ availableQuantity: 0 })
      .where(
        and(
          eq(supplierProducts.storeId, storeId),
          eq(supplierProducts.supplierId, supplierId),
          eq(supplierProducts.productId, productId),
        ),
      );
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 4 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)));

    const resReject = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [productId],
      awaitSupplierAgent: true,
    });
    expect(resReject.length).toBe(1);
    expect(resReject[0]!.status).toBe('REJECTED');
    expect(resReject[0]!.approvedQty).toBe(0);

    // Restore supplier stock
    await app.dbConn.db
      .update(supplierProducts)
      .set({ availableQuantity: 100 })
      .where(
        and(
          eq(supplierProducts.storeId, storeId),
          eq(supplierProducts.supplierId, supplierId),
          eq(supplierProducts.productId, productId),
        ),
      );
  }, 20_000);

  it('verifies 80/20 partial vs full supplier approval distribution and constraints across 1000 trials', () => {
    let partialCount = 0;
    let fullCount = 0;

    for (let i = 0; i < 1000; i++) {
      const outcome = computeSupplierDecisionOutcome({
        requestedQuantity: 30,
        availableAtSupplier: 100,
        unit: 'packets',
        partialApprovalRate: 0.8,
        decisionRoll: (i + 0.5) / 1000,
        quantityRatioRoll: (i % 10) / 10,
      });

      if (outcome.approvalStatus === 'PARTIALLY_APPROVED') {
        partialCount += 1;
        expect(outcome.approvedQuantity).toBeGreaterThan(0);
        expect(outcome.approvedQuantity).toBeLessThan(30);
        expect(outcome.approvalReason.length).toBeGreaterThan(10);
      } else if (outcome.approvalStatus === 'APPROVED') {
        fullCount += 1;
        expect(outcome.approvedQuantity).toBe(30);
      } else {
        throw new Error(`Unexpected status ${outcome.approvalStatus}`);
      }
    }

    expect(partialCount).toBe(800);
    expect(fullCount).toBe(200);

    const unavailable = computeSupplierDecisionOutcome({
      requestedQuantity: 30,
      availableAtSupplier: 0,
      unit: 'packets',
    });
    expect(unavailable.approvalStatus).toBe('REJECTED');
    expect(unavailable.approvedQuantity).toBe(0);
  });

  it('verifies persistent reorder notification appears after low-stock reorder and Dismiss preserves PO', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    const cookieHeader = loginRes.headers['set-cookie'];
    const cookie = Array.isArray(cookieHeader) ? cookieHeader[0]!.split(';')[0]! : String(cookieHeader).split(';')[0]!;

    const [row] = await app.dbConn.db
      .select({ productId: products.id })
      .from(products)
      .innerJoin(supplierProducts, eq(supplierProducts.productId, products.id))
      .where(and(eq(products.storeId, storeId), eq(supplierProducts.isPreferred, true)))
      .limit(1);

    await app.dbConn.db
      .update(purchaseOrders)
      .set({ status: 'RECEIVED', notificationDismissedAt: new Date() })
      .where(eq(purchaseOrders.storeId, storeId));

    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 8, targetStockQty: 30 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, row!.productId)));

    const reorders = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [row!.productId],
      awaitSupplierAgent: true,
    });
    expect(reorders.length).toBe(1);
    const poId = reorders[0]!.purchaseOrderId!;

    const notifRes1 = await app.inject({
      method: 'GET',
      url: '/api/v1/suppliers/reorder-notifications',
      headers: { cookie },
    });
    expect(notifRes1.statusCode).toBe(200);
    const body1 = notifRes1.json() as {
      notifications: Array<{ purchaseOrderId: string; currentStock: number | null; reorderThreshold: number }>;
    };
    const found = body1.notifications.find((n) => n.purchaseOrderId === poId);
    expect(found).toBeDefined();
    expect(found!.currentStock).toBe(8);
    expect(found!.reorderThreshold).toBe(10);

    // Dismiss notification
    const dismissRes = await app.inject({
      method: 'POST',
      url: `/api/v1/suppliers/purchase-orders/${poId}/dismiss-notification`,
      headers: { cookie },
    });
    expect(dismissRes.statusCode).toBe(200);

    // Notification must stay hidden on subsequent fetch ("refresh")
    const notifRes2 = await app.inject({
      method: 'GET',
      url: '/api/v1/suppliers/reorder-notifications',
      headers: { cookie },
    });
    const body2 = notifRes2.json() as { notifications: Array<{ purchaseOrderId: string }> };
    expect(body2.notifications.some((n) => n.purchaseOrderId === poId)).toBe(false);

    // PO itself must remain intact in database/API
    const poRes = await app.inject({
      method: 'GET',
      url: `/api/v1/suppliers/purchase-orders/${poId}`,
      headers: { cookie },
    });
    expect(poRes.statusCode).toBe(200);
    const poBody = poRes.json() as { purchaseOrder: { id: string; status: string } };
    expect(poBody.purchaseOrder.id).toBe(poId);
    expect(poBody.purchaseOrder.status).not.toBe('cancelled');
  }, 20_000);

  it('verifies dynamic customer memory across multiple completed orders, recency vs brand, 100g catalogue sync & isolation', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    const cookieHeader = loginRes.headers['set-cookie'];
    const cookie = Array.isArray(cookieHeader) ? cookieHeader[0]!.split(';')[0]! : String(cookieHeader).split(';')[0]!;

    // Reset demo to deterministic state (Aarav has Hide & Seek 100g, stock 0)
    await app.inject({ method: 'POST', url: '/api/v1/demo/reset', headers: { cookie } });

    const allCustomers = await app.services.customer.searchCustomers({ storeId, query: 'Aarav' });
    const aarav = allCustomers.find((c) => c.name.includes('Aarav'))!;
    expect(aarav).toBeDefined();

    // Ensure no leftover test orders for Aarav from prior test suites affect the baseline
    const hideAndSeekList = await app.services.inventory.searchProducts({ storeId, query: 'Hide & Seek' });
    const hideAndSeekId = hideAndSeekList[0]!.productId;
    await app.dbConn.db.execute(
      `DELETE FROM bill_items WHERE bill_id IN (SELECT id FROM bills WHERE order_id IN (SELECT id FROM orders WHERE customer_id = '${aarav.id}'))`,
    );
    await app.dbConn.db.execute(
      `DELETE FROM bills WHERE order_id IN (SELECT id FROM orders WHERE customer_id = '${aarav.id}')`,
    );
    await app.dbConn.db.execute(
      `DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_id = '${aarav.id}')`,
    );
    await app.dbConn.db.execute(`DELETE FROM orders WHERE customer_id = '${aarav.id}'`);
    await app.dbConn.db.execute(
      `DELETE FROM customer_purchase_history WHERE customer_id = '${aarav.id}' AND product_id <> '${hideAndSeekId}'`,
    );

    // 1. Verify no stale 120g mismatch in Aarav's biscuit preference
    const initialPrefs = await app.services.customer.getCustomerPreferences({
      storeId,
      customerId: aarav.id,
    });
    const biscuitPref = initialPrefs.find((p) => p.key === 'biscuit');
    expect(biscuitPref).toBeDefined();
    expect(biscuitPref!.value).toContain('100g');
    expect(biscuitPref!.value).not.toContain('120g');

    // 2. Natural language resolution for out-of-stock Hide & Seek
    const lastBiscuit1 = await app.services.customer.getLastPurchasedProduct({
      storeId,
      customerId: aarav.id,
      query: 'OO last time wala biscuit kardo bhaiya',
    });
    expect(lastBiscuit1.found).toBe(true);
    expect(lastBiscuit1.bestMatch!.productName).toContain('Hide & Seek');
    expect(lastBiscuit1.bestMatch!.packSize).toBe('100g');
    expect(lastBiscuit1.bestMatch!.isOutOfStock).toBe(true);

    // 3. Find Good Day and Bourbon in catalogue & ensure stock > 5
    const goodDayList = await app.services.inventory.searchProducts({ storeId, query: 'Good Day' });
    const bourbonList = await app.services.inventory.searchProducts({ storeId, query: 'Bourbon' });
    const goodDay = goodDayList[0]!;
    const bourbon = bourbonList[0]!;

    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 20 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, goodDay.productId)));
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 20 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, bourbon.productId)));

    // Draft / cart alone must NOT change purchase memory
    await app.services.billing.createDraftOrder({
      storeId,
      customerId: aarav.id,
      items: [{ productId: goodDay.productId, quantity: 2 }],
    });
    const afterDraft = await app.services.customer.getLastPurchasedProduct({
      storeId,
      customerId: aarav.id,
      query: 'last time wala biscuit',
    });
    expect(afterDraft.bestMatch!.productName).toContain('Hide & Seek');

    // Complete Order 1: Britannia Good Day (2 packets)
    await app.services.billing.finalizeCheckout({
      storeId,
      customerId: aarav.id,
      items: [{ productId: goodDay.productId, quantity: 2 }],
      paymentMethod: 'cash',
      customerConfirmed: true,
      idempotencyKey: `mem-test-1-${Date.now()}`,
    });

    // Small delay so confirmedAt timestamps are strictly ordered
    await new Promise((r) => setTimeout(r, 25));

    // Complete Order 2: Britannia Bourbon (3 packets)
    await app.services.billing.finalizeCheckout({
      storeId,
      customerId: aarav.id,
      items: [{ productId: bourbon.productId, quantity: 3 }],
      paymentMethod: 'upi',
      customerConfirmed: true,
      idempotencyKey: `mem-test-2-${Date.now()}`,
    });

    // "Last time wala biscuit" must resolve Bourbon (most recent!), NOT Good Day or Hide & Seek
    const lastBiscuit2 = await app.services.customer.getLastPurchasedProduct({
      storeId,
      customerId: aarav.id,
      query: 'Last time wala biscuit de do',
    });
    expect(lastBiscuit2.found).toBe(true);
    expect(lastBiscuit2.bestMatch!.productId).toBe(bourbon.productId);
    expect(lastBiscuit2.bestMatch!.productName).toContain('Bourbon');

    // "Parle wala biscuit phir se de do" must resolve Parle Hide & Seek from history
    const parleMatch = await app.services.customer.getLastPurchasedProduct({
      storeId,
      customerId: aarav.id,
      query: 'Parle wala biscuit phir se de do',
    });
    expect(parleMatch.found).toBe(true);
    expect(parleMatch.bestMatch!.productName).toContain('Hide & Seek');

    // Customer detail API must return updated memorySummary & preferences
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/customers/${aarav.id}`,
      headers: { cookie },
    });
    expect(detailRes.statusCode).toBe(200);
    const detailBody = detailRes.json() as {
      memorySummary: { lastPurchasedBiscuit: { productId: string } | null };
      preferences: Array<{ key: string; value: string }>;
    };
    expect(detailBody.memorySummary.lastPurchasedBiscuit?.productId).toBe(bourbon.productId);
    expect(detailBody.preferences.find((p) => p.key === 'biscuit')?.value).toContain('Bourbon');

    // Customer isolation: another customer must NOT inherit Aarav's memory
    const [otherCustomer] = await app.dbConn.db
      .insert(customers)
      .values({
        storeId,
        name: 'Isolated Test Customer',
        phone: `+9198${Date.now().toString().slice(-8)}`,
      })
      .returning();
    const otherMem = await app.services.customer.getCustomerMemorySummary({
      storeId,
      customerId: otherCustomer!.id,
    });
    expect(otherMem.lastPurchasedProduct).toBeNull();
    expect(otherMem.lastPurchasedBiscuit).toBeNull();
  }, 20_000);

  it('verifies two-stage judge-controlled reorder: Stage A (AWAITING_DEMO_START, no negotiation) -> Stage B (atomic GO, no duplicate rerun)', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    const cookieHeader = loginRes.headers['set-cookie'];
    const cookie = Array.isArray(cookieHeader) ? cookieHeader[0]!.split(';')[0]! : String(cookieHeader).split(';')[0]!;

    const [row] = await app.dbConn.db
      .select({ productId: products.id, productName: products.name })
      .from(products)
      .innerJoin(supplierProducts, eq(supplierProducts.productId, products.id))
      .where(and(eq(products.storeId, storeId), eq(supplierProducts.isPreferred, true)))
      .limit(1);
    const productId = row!.productId;

    // Clear open POs
    await app.dbConn.db
      .update(purchaseOrders)
      .set({ status: 'RECEIVED', workflowStatus: 'COMPLETED' })
      .where(eq(purchaseOrders.storeId, storeId));

    // Set stock to 12, then customer checkout buys 4 -> remaining 8 (< 10)
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 12 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)));

    await app.services.billing.finalizeCheckout({
      storeId,
      items: [{ productId, quantity: 4 }],
      paymentMethod: 'cash',
      customerConfirmed: true,
      idempotencyKey: `stage-ab-${Date.now()}`,
    });

    // Stage A: PO must be in AWAITING_DEMO_START with empty conversation and stock still 8!
    const [invStageA] = await app.dbConn.db
      .select({ quantityOnHand: inventory.quantityOnHand })
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)))
      .limit(1);
    expect(invStageA!.quantityOnHand).toBe(8);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/suppliers',
      headers: { cookie },
    });
    const listBody = listRes.json() as {
      purchaseOrders: Array<{
        id: string;
        workflowStatus: string;
        aiCommunicationJson: unknown[];
      }>;
    };
    const pendingPo = listBody.purchaseOrders.find(
      (p) => p.workflowStatus === 'AWAITING_DEMO_START',
    );
    expect(pendingPo).toBeDefined();
    expect(pendingPo!.aiCommunicationJson).toEqual([]);

    // Stage B: Judge clicks GO -> POST /suppliers/purchase-orders/:id/start-demo
    const goRes = await app.inject({
      method: 'POST',
      url: `/api/v1/suppliers/purchase-orders/${pendingPo!.id}/start-demo`,
      headers: { cookie },
    });
    expect(goRes.statusCode).toBe(200);
    const goBody = goRes.json() as {
      alreadyCompleted: boolean;
      reorder: { workflowStatus: string; communication: unknown[] };
    };
    expect(goBody.alreadyCompleted).toBe(false);
    expect(goBody.reorder.workflowStatus).toBe('COMPLETED');
    expect(goBody.reorder.communication.length).toBeGreaterThanOrEqual(4);

    // Reopening / clicking GO again on completed PO must NOT rerun supplier approval or change inventory
    const [invAfterGo] = await app.dbConn.db
      .select({ quantityOnHand: inventory.quantityOnHand })
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)))
      .limit(1);

    const goAgainRes = await app.inject({
      method: 'POST',
      url: `/api/v1/suppliers/purchase-orders/${pendingPo!.id}/start-demo`,
      headers: { cookie },
    });
    expect(goAgainRes.statusCode).toBe(200);
    const goAgainBody = goAgainRes.json() as { alreadyCompleted: boolean };
    expect(goAgainBody.alreadyCompleted).toBe(true);

    const [invAfterSecondGo] = await app.dbConn.db
      .select({ quantityOnHand: inventory.quantityOnHand })
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)))
      .limit(1);
    expect(invAfterSecondGo!.quantityOnHand).toBe(invAfterGo!.quantityOnHand);
  }, 20_000);

  it('POST /chat/promo-suggestion returns a validated active in-stock product without calling Gemini in test mode', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    const cookieHeader = loginRes.headers['set-cookie'];
    const cookie = Array.isArray(cookieHeader) ? cookieHeader[0]!.split(';')[0]! : String(cookieHeader).split(';')[0]!;

    const res1 = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/promo-suggestion',
      headers: { cookie },
      payload: {},
    });
    expect(res1.statusCode).toBe(200);
    const body1 = res1.json() as {
      product: { id: string; name: string; quantityOnHand: number; pricePaise: number } | null;
      title: string;
      message: string;
      usedFallback: boolean;
    };
    expect(body1.product).not.toBeNull();
    expect(body1.product!.quantityOnHand).toBeGreaterThan(0);
    expect(body1.product!.pricePaise).toBeGreaterThan(0);
    expect(body1.message.length).toBeGreaterThan(10);

    // Requesting another suggestion excludes currentProductId
    const res2 = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/promo-suggestion',
      headers: { cookie },
      payload: {
        currentProductId: body1.product!.id,
        excludeProductIds: [body1.product!.id],
      },
    });
    expect(res2.statusCode).toBe(200);
    const body2 = res2.json() as { product: { id: string; quantityOnHand: number } | null };
    expect(body2.product).not.toBeNull();
    expect(body2.product!.id).not.toBe(body1.product!.id);
    expect(body2.product!.quantityOnHand).toBeGreaterThan(0);
  });
});
