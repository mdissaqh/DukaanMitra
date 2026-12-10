import { GoogleGenAI } from '@google/genai';
import {
  and,
  desc,
  eq,
  gte,
  sql,
  billItems,
  bills,
  customers,
  inventory,
  orders,
  productCategories,
  products,
  purchaseOrders,
  type Database,
} from '@dukaanmitra/database';
import { formatInr } from '@dukaanmitra/shared';

export interface OwnerInsightCard {
  id: string;
  category: 'velocity' | 'low_stock' | 'customer_pattern' | 'slow_mover';
  title: string;
  summary: string;
  backingData: Record<string, unknown>;
}

export class AnalyticsService {
  private readonly ai: GoogleGenAI | null;

  constructor(
    private readonly db: Database,
    private readonly modelName: string,
    apiKey?: string,
  ) {
    this.ai =
      apiKey && apiKey !== 'your_gemini_api_key_here' ? new GoogleGenAI({ apiKey }) : null;
  }

  async getBusinessAnalytics(storeId: string) {
    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - 6);

    const monthStart = new Date(todayStart);
    monthStart.setDate(monthStart.getDate() - 29);

    const todayIso = todayStart.toISOString();
    const weekIso = weekStart.toISOString();
    const monthIso = monthStart.toISOString();

    const [
      [salesAgg],
      [orderVolumeRow],
      [repeatCustomersRow],
      bestSelling,
      slowMoving,
      categorySales,
      frequentlyReordered,
    ] = await Promise.all([
      this.db
        .select({
          dailyPaise: sql<number>`coalesce(sum(${bills.totalPaise}) filter (where ${bills.issuedAt} >= ${todayIso}::timestamptz), 0)::bigint`,
          weeklyPaise: sql<number>`coalesce(sum(${bills.totalPaise}) filter (where ${bills.issuedAt} >= ${weekIso}::timestamptz), 0)::bigint`,
          monthlyPaise: sql<number>`coalesce(sum(${bills.totalPaise}) filter (where ${bills.issuedAt} >= ${monthIso}::timestamptz), 0)::bigint`,
        })
        .from(bills)
        .where(and(eq(bills.storeId, storeId), sql`${bills.paymentStatus} != 'voided'`)),
      this.db
        .select({
          totalOrders: sql<number>`count(*)::int`,
          confirmedOrders: sql<number>`count(*) filter (where ${orders.status} = 'confirmed')::int`,
          draftOrders: sql<number>`count(*) filter (where ${orders.status} = 'draft')::int`,
        })
        .from(orders)
        .where(eq(orders.storeId, storeId)),
      this.db
        .select({
          totalCustomers: sql<number>`count(*)::int`,
          repeatCustomers: sql<number>`count(*) filter (where ${customers.totalOrders} >= 2)::int`,
        })
        .from(customers)
        .where(eq(customers.storeId, storeId)),
      this.db
        .select({
          productId: billItems.productId,
          productName: billItems.productName,
          unitsSold: sql<number>`coalesce(sum(${billItems.quantity}), 0)::int`,
          revenuePaise: sql<number>`coalesce(sum(${billItems.lineTotalPaise}), 0)::bigint`,
        })
        .from(billItems)
        .where(eq(billItems.storeId, storeId))
        .groupBy(billItems.productId, billItems.productName)
        .orderBy(desc(sql`sum(${billItems.quantity})`))
        .limit(5),
      this.db
        .select({
          productId: products.id,
          productName: products.name,
          stockQty: inventory.quantityOnHand,
          soldUnits: sql<number>`coalesce(sum(${billItems.quantity}), 0)::int`,
        })
        .from(products)
        .innerJoin(inventory, eq(inventory.productId, products.id))
        .leftJoin(billItems, eq(billItems.productId, products.id))
        .where(and(eq(products.storeId, storeId), eq(products.isActive, true)))
        .groupBy(products.id, products.name, inventory.quantityOnHand)
        .orderBy(sql`coalesce(sum(${billItems.quantity}), 0) asc`, desc(inventory.quantityOnHand))
        .limit(5),
      this.db
        .select({
          categoryName: productCategories.name,
          revenuePaise: sql<number>`coalesce(sum(${billItems.lineTotalPaise}), 0)::bigint`,
          unitsSold: sql<number>`coalesce(sum(${billItems.quantity}), 0)::int`,
        })
        .from(billItems)
        .innerJoin(products, eq(billItems.productId, products.id))
        .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
        .where(eq(billItems.storeId, storeId))
        .groupBy(productCategories.name)
        .orderBy(desc(sql`sum(${billItems.lineTotalPaise})`)),
      this.db
        .select({
          poCount: sql<number>`count(*)::int`,
        })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.storeId, storeId)),
    ]);

    return {
      sales: {
        dailyPaise: Number(salesAgg?.dailyPaise ?? 0),
        weeklyPaise: Number(salesAgg?.weeklyPaise ?? 0),
        monthlyPaise: Number(salesAgg?.monthlyPaise ?? 0),
      },
      orderVolume: orderVolumeRow ?? { totalOrders: 0, confirmedOrders: 0, draftOrders: 0 },
      customerRetention: repeatCustomersRow ?? { totalCustomers: 0, repeatCustomers: 0 },
      bestSelling: bestSelling.map((b) => ({ ...b, revenuePaise: Number(b.revenuePaise) })),
      slowMoving,
      categorySales: categorySales.map((c) => ({
        categoryName: c.categoryName,
        revenueRupees: Number(c.revenuePaise) / 100,
        revenuePaise: Number(c.revenuePaise),
        unitsSold: c.unitsSold,
      })),
      purchaseOrderCount: frequentlyReordered[0]?.poCount ?? 0,
    };
  }

  async getOwnerInsights(storeId: string, useGeminiSummary = false) {
    const analytics = await this.getBusinessAnalytics(storeId);
    const lowStock = await this.db
      .select({
        productId: products.id,
        name: products.name,
        quantityOnHand: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
      })
      .from(inventory)
      .innerJoin(products, eq(inventory.productId, products.id))
      .where(
        and(
          eq(inventory.storeId, storeId),
          eq(products.isActive, true),
          sql`${inventory.quantityOnHand} <= ${inventory.reorderLevel}`,
        ),
      );

    // Co-purchased pairs from customer_purchase_history
    const pairRows = await this.db.execute(
      sql`SELECT p1.name AS item_a, p2.name AS item_b, count(*)::int AS shared_customers
          FROM customer_purchase_history h1
          INNER JOIN customer_purchase_history h2
            ON h1.customer_id = h2.customer_id
           AND h1.store_id = h2.store_id
           AND h1.product_id < h2.product_id
          INNER JOIN products p1 ON p1.id = h1.product_id
          INNER JOIN products p2 ON p2.id = h2.product_id
          WHERE h1.store_id = ${storeId}
          GROUP BY p1.name, p2.name
          ORDER BY shared_customers DESC
          LIMIT 3`,
    );

    const insights: OwnerInsightCard[] = [];

    if (lowStock.length > 0) {
      insights.push({
        id: 'low-stock-watch',
        category: 'low_stock',
        title: `${lowStock.length} product(s) at or below reorder threshold`,
        summary: `${lowStock.map((l) => `${l.name} (${l.quantityOnHand} left)`).slice(0, 3).join(', ')} need supplier replenishment.`,
        backingData: {
          lowStockCount: lowStock.length,
          items: lowStock.slice(0, 5),
        },
      });
    }

    if (analytics.bestSelling.length > 0) {
      const top = analytics.bestSelling[0]!;
      insights.push({
        id: 'top-velocity',
        category: 'velocity',
        title: `${top.productName} is your #1 seller`,
        summary: `${top.unitsSold} units sold generating ${formatInr(top.revenuePaise)}. Consider keeping buffer stock ready.`,
        backingData: top,
      });
    }

    const topPair = (pairRows as unknown as Array<{
      item_a: string;
      item_b: string;
      shared_customers: number;
    }>)[0];
    if (topPair) {
      insights.push({
        id: 'co-purchase-pattern',
        category: 'customer_pattern',
        title: 'Frequent basket pairing detected',
        summary: `Returning customers frequently buy ${topPair.item_a} and ${topPair.item_b} together.`,
        backingData: topPair,
      });
    }

    if (analytics.customerRetention.totalCustomers > 0) {
      insights.push({
        id: 'repeat-customers',
        category: 'customer_pattern',
        title: `${analytics.customerRetention.repeatCustomers} of ${analytics.customerRetention.totalCustomers} customers are repeat buyers`,
        summary: `Weekly sales stand at ${formatInr(analytics.sales.weeklyPaise)} across ${analytics.orderVolume.confirmedOrders} confirmed orders.`,
        backingData: {
          retention: analytics.customerRetention,
          weeklySalesPaise: analytics.sales.weeklyPaise,
        },
      });
    }

    let geminiNarrative: string | null = null;
    if (useGeminiSummary && this.ai && insights.length > 0) {
      try {
        const res = await this.ai.models.generateContent({
          model: this.modelName,
          contents: `Summarize these verified kirana store metrics in 2 short, practical sentences for the store owner. Do NOT invent any numbers not present in the JSON:\n${JSON.stringify(insights.map((i) => ({ title: i.title, backingData: i.backingData })))}`,
          config: { temperature: 0.2 },
        });
        geminiNarrative = res.text?.trim() ?? null;
      } catch {
        geminiNarrative = null;
      }
    }

    return {
      insights,
      geminiNarrative,
      analytics,
    };
  }
}
