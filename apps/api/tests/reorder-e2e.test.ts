import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { io as ioClient } from 'socket.io-client';
import {
  and,
  eq,
  auditLogs,
  inventory,
  lowStockAlerts,
  products,
  purchaseOrderItems,
  purchaseOrders,
  stores,
  supplierProducts,
  suppliers,
} from '@dukaanmitra/database';
import { SOCKET_EVENTS } from '@dukaanmitra/shared';
import { buildApp } from '../src/app.js';
import { McpClientManager } from '../src/mcp/client/manager.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('End-to-End Automatic Reorder Pipeline (Tests A-F)', () => {
  let app: FastifyInstance;
  let mcpClient: McpClientManager;
  let baseUrl: string;
  let storeId: string;
  let sessionCookie: string;
  let maggiId: string;
  let maggiSku: string;
  let maggiCategoryId: string;
  let maggiSupplierId: string;
  let secondSupplierId: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral port');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    expect(loginRes.statusCode).toBe(200);
    const rawCookie = loginRes.headers['set-cookie'];
    sessionCookie = Array.isArray(rawCookie) ? rawCookie[0]!.split(';')[0]! : String(rawCookie).split(';')[0]!;

    await app.inject({
      method: 'POST',
      url: '/api/v1/demo/reset',
      headers: { cookie: sessionCookie },
    });

    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.slug, 'sharma-kirana'))
      .limit(1);
    if (!store) throw new Error('Seed store not found');
    storeId = store.id;

    const storeProducts = await app.dbConn.db
      .select()
      .from(products)
      .where(eq(products.storeId, storeId));
    const maggi = storeProducts.find((p) => p.name.toLowerCase().includes('maggi'));
    if (!maggi) throw new Error('Maggi not found');
    maggiId = maggi.id;
    maggiSku = maggi.sku;
    maggiCategoryId = maggi.categoryId;

    const spRows = await app.dbConn.db
      .select()
      .from(supplierProducts)
      .where(and(eq(supplierProducts.storeId, storeId), eq(supplierProducts.productId, maggiId)))
      .limit(1);
    if (!spRows[0]) throw new Error('Maggi supplier assignment not found');
    maggiSupplierId = spRows[0].supplierId;

    const allSuppliers = await app.dbConn.db
      .select()
      .from(suppliers)
      .where(eq(suppliers.storeId, storeId));
    const otherSupplier = allSuppliers.find((s) => s.id !== maggiSupplierId);
    if (!otherSupplier) throw new Error('Second supplier not found');
    secondSupplierId = otherSupplier.id;

    mcpClient = new McpClientManager(baseUrl, app.env.SESSION_SECRET);
    await mcpClient.connectAll();
    // Wire mcpClientManager on app so ReorderAutomationService invokes Supplier MCP directly
    app.mcpClientManager = mcpClient;
  });

  afterAll(async () => {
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

  it('Test A, C, D, E, F: stock < 5 creates persisted PO, emits Socket.IO to supplier room, isolates suppliers, and matches DB/API/MCP', async () => {
    // Clear any open POs for Maggi first
    await app.dbConn.db
      .update(purchaseOrders)
      .set({ status: 'cancelled' })
      .where(eq(purchaseOrders.storeId, storeId));

    // Set Maggi stock to 10 -> no reorder (< 10 is required)
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 10 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, maggiId)));

    const checkAt10 = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [maggiId],
    });
    expect(checkAt10).toHaveLength(0);

    // Connect Socket.IO client and join Maggi's supplier room
    const socket = ioClient(baseUrl, {
      extraHeaders: { cookie: sessionCookie },
      transports: ['websocket'],
    });

    await new Promise<void>((resolveConn, rejectConn) => {
      const timer = setTimeout(() => rejectConn(new Error('Socket connect timeout')), 4000);
      socket.on('connect', () => {
        socket.emit(SOCKET_EVENTS.ROOM_JOIN, { supplierId: maggiSupplierId }, () => {
          clearTimeout(timer);
          resolveConn();
        });
      });
      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        rejectConn(err);
      });
    });

    const receivedSocketEvents: Array<Record<string, unknown>> = [];
    socket.on(SOCKET_EVENTS.REORDER_CREATED, (payload: Record<string, unknown>) => {
      receivedSocketEvents.push(payload);
    });

    // Reduce Maggi stock from 6 -> 4 via adjust_inventory (triggers auto-reorder)
    await mcpClient.callTool('adjust_inventory', {
      storeId,
      productId: maggiId,
      deltaQuantity: -2,
      reason: 'e2e test 6->4',
      actorRole: 'owner',
      actorId: 'test-owner',
    });

    // Wait briefly for Socket.IO delivery
    await new Promise((r) => setTimeout(r, 200));

    // Test D: Socket.IO event delivered to supplier room with complete non-undefined payload
    expect(receivedSocketEvents.length).toBeGreaterThanOrEqual(1);
    const evt = receivedSocketEvents.find((e) => e.productId === maggiId)!;
    expect(evt).toBeDefined();
    expect(evt.purchaseOrderId).toBeTruthy();
    expect(evt.poNumber).toBeTruthy();
    expect(evt.supplierId).toBe(maggiSupplierId);
    expect(evt.sku).toBe(maggiSku);
    expect(evt.status).toBe('AWAITING_SUPPLIER_APPROVAL');

    // Test C: Re-running low-stock check does NOT create duplicate pending PO
    const dupRes = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [maggiId],
    });
    expect(dupRes).toHaveLength(1);
    expect(dupRes[0]!.triggered).toBe(false);

    // Test E: Supplier filtering isolates Maggi's supplier vs secondSupplier
    const sup1ApiRes = await app.inject({
      method: 'GET',
      url: `/api/v1/suppliers/purchase-orders?supplierId=${maggiSupplierId}`,
      headers: { cookie: sessionCookie },
    });
    expect(sup1ApiRes.statusCode).toBe(200);
    const sup1Pos = (sup1ApiRes.json() as {
      purchaseOrders: Array<{
        id: string;
        poNumber: string;
        supplierId: string;
        storeName: string;
        items: Array<{ productId: string; sku: string; requestedQuantity: number }>;
      }>;
    }).purchaseOrders;

    const matchingPo = sup1Pos.find((p) => p.id === evt.purchaseOrderId);
    expect(matchingPo).toBeDefined();
    expect(matchingPo!.supplierId).toBe(maggiSupplierId);
    expect(matchingPo!.storeName).toBeTruthy();
    expect(matchingPo!.items[0]!.productId).toBe(maggiId);
    expect(matchingPo!.items[0]!.sku).toBe(maggiSku);

    const sup2ApiRes = await app.inject({
      method: 'GET',
      url: `/api/v1/suppliers/purchase-orders?supplierId=${secondSupplierId}`,
      headers: { cookie: sessionCookie },
    });
    const sup2Pos = (sup2ApiRes.json() as { purchaseOrders: Array<{ id: string }> }).purchaseOrders;
    expect(sup2Pos.some((p) => p.id === evt.purchaseOrderId)).toBe(false);

    // Test F: Compare PostgreSQL, API, and MCP list_supplier_purchase_orders
    const [dbPo] = await app.dbConn.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, String(evt.purchaseOrderId)));
    expect(dbPo).toBeDefined();
    expect(dbPo!.supplierId).toBe(maggiSupplierId);

    const [dbPoItem] = await app.dbConn.db
      .select()
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.purchaseOrderId, dbPo!.id));
    expect(dbPoItem!.productId).toBe(maggiId);
    expect(dbPoItem!.skuSnapshot).toBe(maggiSku);

    const mcpListRes = await mcpClient.callTool<{
      purchaseOrders: Array<{ id: string; poNumber: string; supplierId: string }>;
    }>('list_supplier_purchase_orders', {
      storeId,
      supplierId: maggiSupplierId,
    });
    expect(mcpListRes.purchaseOrders.some((p) => p.id === dbPo!.id)).toBe(true);

    // Test D reconnect: disconnect and verify HTTP refresh still returns PO
    socket.disconnect();
    const afterReconnectRes = await app.inject({
      method: 'GET',
      url: `/api/v1/suppliers?supplierId=${maggiSupplierId}`,
      headers: { cookie: sessionCookie },
    });
    expect(afterReconnectRes.statusCode).toBe(200);
    const afterPos = (afterReconnectRes.json() as { purchaseOrders: Array<{ id: string }> }).purchaseOrders;
    expect(afterPos.some((p) => p.id === dbPo!.id)).toBe(true);
  });

  it('Test B: missing supplier assignment records alert & audit warning without creating invalid PO', async () => {
    // Find a product without a supplier assignment or temporarily create one
    const [unassignedProd] = await app.dbConn.db
      .insert(products)
      .values({
        storeId,
        categoryId: maggiCategoryId,
        sku: `NO-SUP-${randomUUID().slice(0, 6).toUpperCase()}`,
        name: 'Unassigned Test Item',
        unit: 'piece',
        pricePaise: 2500,
      })
      .returning();

    await app.dbConn.db.insert(inventory).values({
      storeId,
      productId: unassignedProd!.id,
      quantityOnHand: 3,
      reorderLevel: 5,
      targetStockQty: 20,
      reorderQuantity: 15,
      autoReorderEnabled: true,
    });

    const res = await app.services.reorderAutomation.processLowStockProducts({
      storeId,
      productIds: [unassignedProd!.id],
    });
    expect(res).toHaveLength(1);
    expect(res[0]!.triggered).toBe(false);
    expect(res[0]!.status).toBe('MISSING_SUPPLIER');

    // Verify no PO was created for this product
    const poItems = await app.dbConn.db
      .select()
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.productId, unassignedProd!.id));
    expect(poItems).toHaveLength(0);

    // Verify store owner alert + audit log were recorded
    const alerts = await app.dbConn.db
      .select()
      .from(lowStockAlerts)
      .where(
        and(
          eq(lowStockAlerts.storeId, storeId),
          eq(lowStockAlerts.productId, unassignedProd!.id),
          eq(lowStockAlerts.status, 'open'),
        ),
      );
    expect(alerts).toHaveLength(1);

    const audits = await app.dbConn.db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.storeId, storeId),
          eq(auditLogs.action, 'AUTO_REORDER_MISSING_SUPPLIER'),
          eq(auditLogs.entityId, unassignedProd!.id),
        ),
      );
    expect(audits).toHaveLength(1);

    // Clean up temporary test product
    await app.dbConn.db.delete(lowStockAlerts).where(eq(lowStockAlerts.productId, unassignedProd!.id));
    await app.dbConn.db.delete(inventory).where(eq(inventory.productId, unassignedProd!.id));
    await app.dbConn.db.delete(products).where(eq(products.id, unassignedProd!.id));
  });

  it('verifies all demo products have active suppliers, supports PUT /inventory/products/:id/supplier, and auto-reorders Haldiram Aloo Bhujia below 5', async () => {
    const invRes = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory',
      headers: { cookie: sessionCookie },
    });
    expect(invRes.statusCode).toBe(200);
    const invBody = invRes.json() as {
      items: Array<{ productId: string; sku: string; name: string; supplierId: string | null; supplierName: string | null }>;
    };
    const unmapped = invBody.items.filter((i) => !i.supplierId);
    expect(unmapped).toHaveLength(0);

    const bhujia = invBody.items.find((i) => i.sku === 'DM-SNCK-001');
    expect(bhujia).toBeDefined();
    expect(bhujia!.supplierId).toBeTruthy();

    // Test PUT /inventory/products/:id/supplier
    const assignRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/inventory/products/${bhujia!.productId}/supplier`,
      headers: { cookie: sessionCookie },
      payload: { supplierId: bhujia!.supplierId },
    });
    expect(assignRes.statusCode).toBe(200);

    // Clear open POs and drop Bhujia stock from 11 to 9 (< 10) -> must create PO and allow supplier approval
    await app.dbConn.db
      .update(purchaseOrders)
      .set({ status: 'cancelled' })
      .where(eq(purchaseOrders.storeId, storeId));
    await app.dbConn.db
      .update(inventory)
      .set({ quantityOnHand: 11 })
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, bhujia!.productId)));

    await mcpClient.callTool('adjust_inventory', {
      storeId,
      productId: bhujia!.productId,
      deltaQuantity: -2,
      reason: 'bhujia 11->9 auto reorder check',
      actorRole: 'owner',
      actorId: 'test-owner',
    });

    const poListRes = await app.inject({
      method: 'GET',
      url: `/api/v1/suppliers/purchase-orders?supplierId=${bhujia!.supplierId}`,
      headers: { cookie: sessionCookie },
    });
    const poList = (poListRes.json() as {
      purchaseOrders: Array<{
        id: string;
        status: string;
        items: Array<{ productId: string; requestedQuantity: number; unit: string }>;
      }>;
    }).purchaseOrders;

    const bhujiaPo = poList.find(
      (p) => p.status === 'AWAITING_SUPPLIER_APPROVAL' && p.items.some((i) => i.productId === bhujia!.productId),
    );
    expect(bhujiaPo).toBeDefined();

    const item = bhujiaPo!.items[0]!;
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/suppliers/purchase-orders/${bhujiaPo!.id}/approve`,
      headers: { cookie: sessionCookie },
      payload: {
        supplierId: bhujia!.supplierId,
        items: [
          {
            productId: item.productId,
            requestedQuantity: item.requestedQuantity,
            approvedQuantity: item.requestedQuantity,
            unit: item.unit,
            status: 'APPROVED',
          },
        ],
      },
    });
    expect(approveRes.statusCode).toBe(200);
  });
});
