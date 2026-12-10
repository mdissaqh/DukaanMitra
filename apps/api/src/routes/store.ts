import type { FastifyInstance } from 'fastify';
import {
  eq,
  and,
  sql,
  stores,
  products,
  inventory,
  customers,
  suppliers,
  lowStockAlerts,
  orders,
  bills,
  auditLogs,
} from '@dukaanmitra/database';
import { storeSettingsUpdateSchema } from '@dukaanmitra/shared';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export async function storeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/store', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);

    if (!store) throw new NotFoundError('Store not found');
    return { store };
  });

  app.patch(
    '/store',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    async (request) => {
      const parsed = storeSettingsUpdateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid store settings payload', parsed.error.flatten());
      }

      const storeId = request.sessionUser!.storeId;
      const [updated] = await app.dbConn.db
        .update(stores)
        .set({
          ...parsed.data,
          updatedAt: new Date(),
        })
        .where(eq(stores.id, storeId))
        .returning();

      if (!updated) throw new NotFoundError('Store not found');

      await app.dbConn.db.insert(auditLogs).values({
        storeId,
        actorType: request.sessionUser!.role === 'owner' ? 'owner' : 'staff',
        actorId: request.sessionUser!.userId,
        action: 'STORE_SETTINGS_UPDATED',
        entityType: 'store',
        entityId: storeId,
        metadataJson: parsed.data,
      });

      return { store: updated };
    },
  );

  app.get('/store/overview', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const db = app.dbConn.db;

    const [
      [store],
      [productCountRow],
      [customerCountRow],
      [supplierCountRow],
      [lowStockCountRow],
      [orderCountRow],
      [billCountRow],
      lowStockList,
    ] = await Promise.all([
      db.select().from(stores).where(eq(stores.id, storeId)).limit(1),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(products)
        .where(and(eq(products.storeId, storeId), eq(products.isActive, true))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(customers)
        .where(eq(customers.storeId, storeId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(suppliers)
        .where(and(eq(suppliers.storeId, storeId), eq(suppliers.isActive, true))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(lowStockAlerts)
        .where(and(eq(lowStockAlerts.storeId, storeId), eq(lowStockAlerts.status, 'open'))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(eq(orders.storeId, storeId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(bills)
        .where(eq(bills.storeId, storeId)),
      db
        .select({
          productId: products.id,
          sku: products.sku,
          name: products.name,
          unit: products.unit,
          packSize: products.packSize,
          pricePaise: products.pricePaise,
          quantityOnHand: inventory.quantityOnHand,
          reorderLevel: inventory.reorderLevel,
        })
        .from(inventory)
        .innerJoin(products, eq(inventory.productId, products.id))
        .where(
          and(
            eq(inventory.storeId, storeId),
            sql`${inventory.quantityOnHand} <= ${inventory.reorderLevel}`,
          ),
        )
        .limit(10),
    ]);

    return {
      store,
      stats: {
        totalProducts: productCountRow?.count ?? 0,
        totalCustomers: customerCountRow?.count ?? 0,
        totalSuppliers: supplierCountRow?.count ?? 0,
        openLowStockAlerts: lowStockCountRow?.count ?? 0,
        totalOrders: orderCountRow?.count ?? 0,
        totalBills: billCountRow?.count ?? 0,
      },
      lowStockItems: lowStockList,
    };
  });
}
