import type { FastifyInstance } from 'fastify';
import {
  and,
  desc,
  eq,
  gte,
  sql,
  auditLogs,
  billItems,
  bills,
  inventory,
  lowStockAlerts,
  orders,
  products,
  stores,
} from '@dukaanmitra/database';
import { requireAuth } from '../middleware/auth.js';

export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.get('/dashboard', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const db = app.dbConn.db;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const sevenDaysAgo = new Date(todayStart);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    const [
      [store],
      [todaySalesRow],
      [todayOrdersRow],
      [pendingOrdersRow],
      [totalProductsRow],
      [lowStockCountRow],
      lowStockItems,
      topSellingProducts,
      revenueRows,
      recentActivity,
    ] = await Promise.all([
      db.select().from(stores).where(eq(stores.id, storeId)).limit(1),
      db
        .select({
          totalPaise: sql<number>`coalesce(sum(${bills.totalPaise}), 0)::bigint`,
          billCount: sql<number>`count(*)::int`,
        })
        .from(bills)
        .where(
          and(
            eq(bills.storeId, storeId),
            gte(bills.issuedAt, todayStart),
            sql`${bills.paymentStatus} != 'voided'`,
          ),
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), gte(orders.createdAt, todayStart))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), eq(orders.status, 'draft'))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(products)
        .where(and(eq(products.storeId, storeId), eq(products.isActive, true))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(lowStockAlerts)
        .where(and(eq(lowStockAlerts.storeId, storeId), eq(lowStockAlerts.status, 'open'))),
      app.services.inventory.listLowStockProducts({ storeId }),
      db
        .select({
          productId: billItems.productId,
          productName: billItems.productName,
          unitsSold: sql<number>`coalesce(sum(${billItems.quantity}), 0)::int`,
          revenuePaise: sql<number>`coalesce(sum(${billItems.lineTotalPaise}), 0)::bigint`,
        })
        .from(billItems)
        .where(eq(billItems.storeId, storeId))
        .groupBy(billItems.productId, billItems.productName)
        .orderBy(desc(sql`sum(${billItems.lineTotalPaise})`))
        .limit(5),
      db
        .select({
          day: sql<string>`to_char(date_trunc('day', ${bills.issuedAt}), 'YYYY-MM-DD')`,
          revenuePaise: sql<number>`coalesce(sum(${bills.totalPaise}), 0)::bigint`,
          ordersCount: sql<number>`count(*)::int`,
        })
        .from(bills)
        .where(
          and(
            eq(bills.storeId, storeId),
            gte(bills.issuedAt, sevenDaysAgo),
            sql`${bills.paymentStatus} != 'voided'`,
          ),
        )
        .groupBy(sql`date_trunc('day', ${bills.issuedAt})`)
        .orderBy(sql`date_trunc('day', ${bills.issuedAt})`),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.storeId, storeId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(8),
    ]);

    const todaySalesPaise = Number(todaySalesRow?.totalPaise ?? 0);
    const todayBillCount = todaySalesRow?.billCount ?? 0;
    const avgOrderValuePaise =
      todayBillCount > 0 ? Math.round(todaySalesPaise / todayBillCount) : 0;

    // Fill all 7 days for smooth Recharts rendering
    const revMap = new Map(revenueRows.map((r) => [r.day, r]));
    const revenueTrend = Array.from({ length: 7 }).map((_, idx) => {
      const d = new Date(sevenDaysAgo);
      d.setDate(sevenDaysAgo.getDate() + idx);
      const key = d.toISOString().slice(0, 10);
      const found = revMap.get(key);
      return {
        date: key,
        label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
        revenueRupees: Number(found?.revenuePaise ?? 0) / 100,
        ordersCount: found?.ordersCount ?? 0,
      };
    });

    const supplierRequirements = await app.services.supplier.getSupplierStockRequirements({
      storeId,
    });

    return {
      store,
      kpis: {
        todaySalesPaise,
        todayOrdersCount: todayOrdersRow?.count ?? 0,
        avgOrderValuePaise,
        totalProducts: totalProductsRow?.count ?? 0,
        lowStockCount: lowStockCountRow?.count ?? 0,
        pendingOrdersCount: pendingOrdersRow?.count ?? 0,
      },
      revenueTrend,
      topSellingProducts: topSellingProducts.map((p) => ({
        ...p,
        revenuePaise: Number(p.revenuePaise),
      })),
      lowStockItems: lowStockItems.slice(0, 8),
      supplierAlerts: supplierRequirements.slice(0, 6),
      recentActivity,
    };
  });

  app.get('/dashboard/insights', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const { explain } = request.query as { explain?: string };
    return app.services.analytics.getOwnerInsights(storeId, explain === 'true');
  });
}
