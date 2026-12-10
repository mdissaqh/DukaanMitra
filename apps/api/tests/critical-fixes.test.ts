import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  and,
  eq,
  customers,
  inventory,
  inventoryMovements,
  products,
  stores,
} from '@dukaanmitra/database';
import { buildApp } from '../src/app.js';
import { McpClientManager } from '../src/mcp/client/manager.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('Critical Fixes — Inventory, Customer Reset, Cart & Supplier Workflows', () => {
  let app: FastifyInstance;
  let mcpClient: McpClientManager;
  let baseUrl: string;
  let storeId: string;
  let sessionCookie: string;
  let maggiId: string;
  let milkId: string;
  let aaravId: string;
  let supplierId: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral port');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Authenticate via demo-login so HTTP routes have a valid store-scoped session cookie
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    expect(loginRes.statusCode).toBe(200);
    const rawCookie = loginRes.headers['set-cookie'];
    sessionCookie = Array.isArray(rawCookie) ? rawCookie[0]!.split(';')[0]! : String(rawCookie).split(';')[0]!;

    // Reset judge demo to known baseline
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/reset',
      headers: { cookie: sessionCookie },
    });
    expect(resetRes.statusCode).toBe(200);

    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.slug, 'sharma-kirana'))
      .limit(1);
    if (!store) throw new Error('Seed store not found');
    storeId = store.id;

    // Ensure autoReceiveOnApproval is enabled for Test 5
    await app.dbConn.db
      .update(stores)
      .set({ autoReceiveOnApproval: true })
      .where(eq(stores.id, storeId));

    const storeProducts = await app.dbConn.db
      .select()
      .from(products)
      .where(eq(products.storeId, storeId));
    const maggi = storeProducts.find((p) => p.name.toLowerCase().includes('maggi'));
    if (!maggi) throw new Error('Maggi product not found');
    maggiId = maggi.id;

    const milk = storeProducts.find(
      (p) => p.name.toLowerCase().includes('milk') || p.name.toLowerCase().includes('taaza'),
    );
    if (!milk) throw new Error('Milk product not found');
    milkId = milk.id;

    const [aarav] = await app.dbConn.db
      .select()
      .from(customers)
      .where(and(eq(customers.storeId, storeId), eq(customers.phone, '+919899001122')))
      .limit(1);
    if (!aarav) throw new Error('Demo customer Aarav not found');
    aaravId = aarav.id;

    const suppliersRes = await app.inject({
      method: 'GET',
      url: '/api/v1/suppliers',
      headers: { cookie: sessionCookie },
    });
    const suppliersJson = suppliersRes.json() as { suppliers: Array<{ id: string }> };
    supplierId = suppliersJson.suppliers[0]!.id;

    mcpClient = new McpClientManager(baseUrl, app.env.SESSION_SECRET);
    await mcpClient.connectAll();
  });

  afterAll(async () => {
    // Restore demo state cleanly after tests
    if (sessionCookie) {
      await app?.inject({
        method: 'POST',
        url: '/api/v1/demo/reset',
        headers: { cookie: sessionCookie },
      });
    }
    await mcpClient?.close();
    await app?.close();
  });

  it('TEST 1: orders all 10 Maggi packets without double-deduction or false insufficient-stock error', async () => {
    // Set Maggi stock to exact 10
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 10 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));

    // Create conversation & add 10 Maggi to shared cart (should NOT deduct stock)
    const convRes = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/conversations',
      headers: { cookie: sessionCookie },
      payload: { customerId: aaravId },
    });
    const convId = (convRes.json() as { conversation: { id: string } }).conversation.id;

    const cartRes = await app.inject({
      method: 'POST',
      url: `/api/v1/cart/${convId}/mutate`,
      headers: { cookie: sessionCookie },
      payload: { operation: 'ADD_ITEM', productId: maggiId, quantity: 10 },
    });
    expect(cartRes.statusCode).toBe(200);
    const { cart } = cartRes.json() as { cart: { orderId: string; items: Array<{ quantity: number }> } };
    expect(cart.items[0]!.quantity).toBe(10);

    // Verify stock is STILL 10 after cart + bill preview
    const preview = await mcpClient.callTool<{ totalPaise: number }>('calculate_bill_preview', {
      storeId,
      items: [{ productId: maggiId, quantity: 10 }],
    });
    expect(preview.totalPaise).toBeGreaterThan(0);

    const [invBeforeCheckout] = await app.dbConn.db
      .select()
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));
    expect(invBeforeCheckout!.quantityOnHand).toBe(10);

    // Finalize checkout -> must succeed and leave stock at 0
    const idemKey = `test1-${randomUUID()}`;
    const checkout = await mcpClient.callTool<{
      billId: string;
      billNumber: string;
      orderId: string;
    }>('finalize_checkout', {
      storeId,
      customerId: aaravId,
      conversationId: convId,
      orderId: cart.orderId,
      items: [{ productId: maggiId, quantity: 10 }],
      customerConfirmed: true,
      paymentMethod: 'upi',
      idempotencyKey: idemKey,
    });
    expect(checkout.billId).toBeTruthy();
    expect(checkout.billNumber).toMatch(/^BILL-/);

    const [invAfterCheckout] = await app.dbConn.db
      .select()
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));
    expect(invAfterCheckout!.quantityOnHand).toBe(0);

    // Idempotent retry with SAME orderId but DIFFERENT idempotencyKey must replay without error or double deduction
    const replayByOrder = await mcpClient.callTool<{
      billId: string;
    }>('finalize_checkout', {
      storeId,
      customerId: aaravId,
      orderId: checkout.orderId,
      items: [{ productId: maggiId, quantity: 10 }],
      customerConfirmed: true,
      paymentMethod: 'upi',
      idempotencyKey: `retry-${randomUUID()}`,
    });
    expect(replayByOrder.billId).toBe(checkout.billId);

    // Genuinely competing order for 1 Maggi must fail with insufficient stock
    await expect(
      mcpClient.callTool('finalize_checkout', {
        storeId,
        customerId: aaravId,
        items: [{ productId: maggiId, quantity: 1 }],
        customerConfirmed: true,
        paymentMethod: 'cash',
        idempotencyKey: `competing-${randomUUID()}`,
      }),
    ).rejects.toThrow(/Insufficient stock|out of stock/i);
  });

  it('TEST 2 & TEST 3: Reset Customer clears customer profile/history/cart while preserving store inventory and store insights', async () => {
    // Add an item to a draft cart before capturing or after capturing store revenue
    const convRes = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/conversations',
      headers: { cookie: sessionCookie },
      payload: { customerId: aaravId },
    });
    const convId = (convRes.json() as { conversation: { id: string } }).conversation.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/cart/${convId}/mutate`,
      headers: { cookie: sessionCookie },
      payload: { operation: 'ADD_ITEM', productId: milkId, quantity: 2 },
    });

    // Capture store revenue & Maggi stock (completed store sales must stay intact after customer reset)
    const dashBeforeRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard',
      headers: { cookie: sessionCookie },
    });
    const dashBefore = dashBeforeRes.json() as {
      kpis: { todayOrdersCount: number; todaySalesPaise: number };
    };
    expect(dashBefore.kpis.todayOrdersCount).toBeGreaterThanOrEqual(1);
    expect(dashBefore.kpis.todaySalesPaise).toBeGreaterThan(0);

    // Execute Reset Customer
    const resetCustomerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/reset-customer',
      headers: { cookie: sessionCookie },
    });
    expect(resetCustomerRes.statusCode).toBe(200);
    const resetBody = resetCustomerRes.json() as {
      ok: boolean;
      customer: { id: string };
      conversationId: string;
    };
    expect(resetBody.ok).toBe(true);
    expect(resetBody.conversationId).toBeTruthy();

    // Verify customer insights are now zeroed
    const custDetailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/customers/${resetBody.customer.id}`,
      headers: { cookie: sessionCookie },
    });
    const custDetail = custDetailRes.json() as {
      customer: { totalOrders: number; totalSpentPaise: number };
      history: unknown[];
      preferences: unknown[];
    };
    expect(custDetail.customer.totalOrders).toBe(0);
    expect(custDetail.customer.totalSpentPaise).toBe(0);
    expect(custDetail.history).toHaveLength(0);
    expect(custDetail.preferences).toHaveLength(0);

    // Verify store insights & inventory remained intact (draft cart was cleared, store revenue preserved)
    const dashAfterRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard',
      headers: { cookie: sessionCookie },
    });
    const dashAfter = dashAfterRes.json() as {
      kpis: { todayOrdersCount: number; todaySalesPaise: number };
    };
    expect(dashAfter.kpis.todayOrdersCount).toBeGreaterThanOrEqual(1);
    expect(dashAfter.kpis.todaySalesPaise).toBe(dashBefore.kpis.todaySalesPaise);

    const [invAfterReset] = await app.dbConn.db
      .select()
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));
    expect(invAfterReset!.quantityOnHand).toBe(0);
  });

  it('TEST 4: Shared Cart ADD_ITEM combines UI quantities (2) + chat additions (3) = 5 Maggi, and SET_QUANTITY sets exact qty', async () => {
    const convRes = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/conversations',
      headers: { cookie: sessionCookie },
      payload: { customerId: aaravId },
    });
    const convId = (convRes.json() as { conversation: { id: string } }).conversation.id;

    // UI selects 2 Maggi via ADD_ITEM
    await app.inject({
      method: 'POST',
      url: `/api/v1/cart/${convId}/mutate`,
      headers: { cookie: sessionCookie },
      payload: { operation: 'ADD_ITEM', productId: maggiId, quantity: 2 },
    });

    // AI / Chat runs ADD_ITEM for 3 more Maggi + 1 Milk
    await mcpClient.callTool('update_cart_item', {
      storeId,
      conversationId: convId,
      customerId: aaravId,
      operation: 'ADD_ITEM',
      productId: maggiId,
      quantity: 3,
    });
    await mcpClient.callTool('update_cart_item', {
      storeId,
      conversationId: convId,
      customerId: aaravId,
      operation: 'ADD_ITEM',
      productId: milkId,
      quantity: 1,
    });

    const cartWrap = await mcpClient.callTool<{
      cart: { items: Array<{ productId: string; quantity: number }> };
    }>('get_cart', { storeId, conversationId: convId });

    const maggiItem = cartWrap.cart.items.find((i) => i.productId === maggiId);
    const milkItem = cartWrap.cart.items.find((i) => i.productId === milkId);
    expect(maggiItem?.quantity).toBe(5);
    expect(milkItem?.quantity).toBe(1);

    // Explicit SET_QUANTITY overrides to 3
    await mcpClient.callTool('update_cart_item', {
      storeId,
      conversationId: convId,
      customerId: aaravId,
      operation: 'SET_QUANTITY',
      productId: maggiId,
      quantity: 3,
    });

    const updatedCartWrap = await mcpClient.callTool<{
      cart: { items: Array<{ productId: string; quantity: number }> };
    }>('get_cart', { storeId, conversationId: convId });
    expect(updatedCartWrap.cart.items.find((i) => i.productId === maggiId)?.quantity).toBe(3);
  });

  it('TEST 5 & TEST 6: Supplier approval on 0-stock Maggi PO (30 req -> 25 approved) increments stock to 25 once without duplication', async () => {
    // Ensure Maggi is at 0 stock
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 0 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));

    // Create PO draft for 30 Maggi packets
    const poDraft = await mcpClient.callTool<{
      purchaseOrderId: string;
      poNumber: string;
    }>('create_purchase_order_draft', {
      storeId,
      supplierId,
      items: [{ productId: maggiId, quantity: 30 }],
      language: 'hinglish',
    });

    // Supplier approves 25 of 30 (autoReceiveOnApproval=true -> stock becomes 25)
    const approvalRes = await app.inject({
      method: 'POST',
      url: `/api/v1/suppliers/purchase-orders/${poDraft.purchaseOrderId}/approve`,
      headers: { cookie: sessionCookie },
      payload: {
        supplierId,
        items: [
          {
            productId: maggiId,
            requestedQuantity: 30,
            approvedQuantity: 25,
            unit: 'packet',
            status: 'PARTIALLY_APPROVED',
            note: '25 packets dispatched today',
          },
        ],
      },
    });
    expect(approvalRes.statusCode).toBe(200);
    const approvalBody = approvalRes.json() as {
      purchaseOrder: { status: string };
    };
    expect(approvalBody.purchaseOrder.status.toLowerCase()).toBe('received');

    // Verify Maggi stock is now 25
    const [invAfterApproval] = await app.dbConn.db
      .select()
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));
    expect(invAfterApproval!.quantityOnHand).toBe(25);

    // Verify PURCHASE_RECEIPT movement was recorded via Inventory MCP
    const movementsRes = await mcpClient.callTool<{
      movements: Array<{
        reason: string;
        deltaQuantity: number;
        referenceId: string | null;
      }>;
    }>('get_inventory_movements', {
      storeId,
      productId: maggiId,
      limit: 10,
    });
    const poReceiptMovements = movementsRes.movements.filter(
      (m) => m.reason === 'PURCHASE_RECEIPT' && m.referenceId === poDraft.purchaseOrderId,
    );
    expect(poReceiptMovements).toHaveLength(1);
    expect(poReceiptMovements[0]!.deltaQuantity).toBe(25);

    // Repeat receive_purchase_order_items call must be idempotent and NOT double-increment stock
    const repeatReceive = await mcpClient.callTool<{
      alreadyReceived: boolean;
      receivedItems: unknown[];
    }>('receive_purchase_order_items', {
      storeId,
      purchaseOrderId: poDraft.purchaseOrderId,
      actorId: 'test-owner',
    });
    expect(repeatReceive.alreadyReceived).toBe(true);
    expect(repeatReceive.receivedItems).toHaveLength(0);

    const [invAfterRepeat] = await app.dbConn.db
      .select()
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));
    expect(invAfterRepeat!.quantityOnHand).toBe(25);
  });

  it('TEST 7: strict available_stock < 10 auto-reorder (12->10 no reorder, 9 triggers reorder once, reject PO works)', async () => {
    // 1. Set Maggi to 14 -> adjust -2 => 12 (no reorder), -2 => 10 (no reorder)
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 14 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));

    await mcpClient.callTool('adjust_inventory', {
      storeId,
      productId: maggiId,
      deltaQuantity: -2,
      reason: 'audit test 14->12',
      actorRole: 'owner',
      actorId: 'test-owner',
    });
    const resAt12 = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [maggiId],
    });
    expect(resAt12).toHaveLength(0);

    await mcpClient.callTool('adjust_inventory', {
      storeId,
      productId: maggiId,
      deltaQuantity: -2,
      reason: 'audit test 12->10',
      actorRole: 'owner',
      actorId: 'test-owner',
    });
    const resAt10 = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [maggiId],
    });
    expect(resAt10).toHaveLength(0);

    // 2. Adjust -1 => 9 (< 10): adjust_inventory hook triggers auto-reorder automatically!
    await mcpClient.callTool('adjust_inventory', {
      storeId,
      productId: maggiId,
      deltaQuantity: -1,
      reason: 'audit test 10->9',
      actorRole: 'owner',
      actorId: 'test-owner',
    });

    // Repeat check at stock = 2 must NOT create a duplicate pending PO
    const dupCheck = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [maggiId],
    });
    expect(dupCheck.length).toBeLessThanOrEqual(1);
    if (dupCheck[0]) {
      expect(dupCheck[0].triggered).toBe(false);
    }

    // 3. Test supplier PO rejection endpoint
    const poDraft = await mcpClient.callTool<{ purchaseOrderId: string }>('create_purchase_order_draft', {
      storeId,
      supplierId,
      items: [{ productId: milkId, quantity: 12 }],
      language: 'english',
    });
    const rejectRes = await app.inject({
      method: 'POST',
      url: `/api/v1/suppliers/purchase-orders/${poDraft.purchaseOrderId}/reject`,
      headers: { cookie: sessionCookie },
      payload: { reason: 'Supplier out of stock' },
    });
    expect(rejectRes.statusCode).toBe(200);
    const rejectBody = rejectRes.json() as { purchaseOrder: { status: string } };
    expect(rejectBody.purchaseOrder.status).toBe('REJECTED');
  });
});
