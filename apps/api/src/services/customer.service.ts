import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  or,
  sql,
  customers,
  customerPreferences,
  customerPurchaseHistory,
  orders,
  orderItems,
  products,
  productCategories,
  productAliases,
  inventory,
  auditLogs,
  type Database,
} from '@dukaanmitra/database';
import { SOCKET_EVENTS } from '@dukaanmitra/shared';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import type { SocketService } from '../realtime/socket.js';

export class CustomerService {
  constructor(
    private readonly db: Database,
    private readonly socketService: SocketService,
  ) {}

  async searchCustomers(params: { storeId: string; query: string; limit?: number }) {
    const q = params.query.trim();
    const limit = Math.min(Math.max(params.limit ?? 10, 1), 30);

    if (!q) {
      return this.db
        .select()
        .from(customers)
        .where(eq(customers.storeId, params.storeId))
        .orderBy(desc(customers.lastOrderAt))
        .limit(limit);
    }

    const pattern = `%${q}%`;
    return this.db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.storeId, params.storeId),
          or(
            ilike(customers.name, pattern),
            ilike(customers.nickname, pattern),
            ilike(customers.phone, pattern),
          ),
        ),
      )
      .limit(limit);
  }

  async getCustomerProfile(params: { storeId: string; customerId: string }) {
    const [customer] = await this.db
      .select()
      .from(customers)
      .where(and(eq(customers.storeId, params.storeId), eq(customers.id, params.customerId)))
      .limit(1);

    if (!customer) {
      throw new NotFoundError('Customer not found in this store');
    }

    return customer;
  }

  async getPurchaseHistory(params: { storeId: string; customerId: string; limit?: number }) {
    await this.getCustomerProfile({ storeId: params.storeId, customerId: params.customerId });
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);

    return this.db
      .select({
        historyId: customerPurchaseHistory.id,
        productId: products.id,
        sku: products.sku,
        productName: products.name,
        brand: products.brand,
        categoryName: productCategories.name,
        unit: products.unit,
        packSize: products.packSize,
        currentPricePaise: products.pricePaise,
        quantityOnHand: inventory.quantityOnHand,
        isActive: products.isActive,
        purchaseCount: customerPurchaseHistory.purchaseCount,
        lastQuantity: customerPurchaseHistory.lastQuantity,
        lastUnitPricePaise: customerPurchaseHistory.lastUnitPricePaise,
        lastPurchasedAt: customerPurchaseHistory.lastPurchasedAt,
      })
      .from(customerPurchaseHistory)
      .innerJoin(products, eq(customerPurchaseHistory.productId, products.id))
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(
        and(
          eq(customerPurchaseHistory.storeId, params.storeId),
          eq(customerPurchaseHistory.customerId, params.customerId),
        ),
      )
      .orderBy(desc(customerPurchaseHistory.lastPurchasedAt))
      .limit(limit);
  }

  async getRecentPurchases(params: { storeId: string; customerId: string; limit?: number }) {
    await this.getCustomerProfile({ storeId: params.storeId, customerId: params.customerId });
    const limit = Math.min(Math.max(params.limit ?? 5, 1), 20);

    return this.db
      .select({
        productId: products.id,
        productName: products.name,
        brand: products.brand,
        categoryName: productCategories.name,
        packSize: products.packSize,
        unit: products.unit,
        currentPricePaise: products.pricePaise,
        purchaseCount: customerPurchaseHistory.purchaseCount,
        lastQuantity: customerPurchaseHistory.lastQuantity,
        lastPurchasedAt: customerPurchaseHistory.lastPurchasedAt,
        availableQty: inventory.quantityOnHand,
      })
      .from(customerPurchaseHistory)
      .innerJoin(products, eq(customerPurchaseHistory.productId, products.id))
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(
        and(
          eq(customerPurchaseHistory.storeId, params.storeId),
          eq(customerPurchaseHistory.customerId, params.customerId),
        ),
      )
      .orderBy(desc(customerPurchaseHistory.lastPurchasedAt))
      .limit(limit);
  }

  async getCustomerPreferences(params: { storeId: string; customerId: string }) {
    await this.getCustomerProfile({ storeId: params.storeId, customerId: params.customerId });

    const rows = await this.db
      .select({
        id: customerPreferences.id,
        storeId: customerPreferences.storeId,
        customerId: customerPreferences.customerId,
        preferenceType: customerPreferences.preferenceType,
        key: customerPreferences.key,
        value: customerPreferences.value,
        productId: customerPreferences.productId,
        confidence: customerPreferences.confidence,
        lastReferencedAt: customerPreferences.lastReferencedAt,
        createdAt: customerPreferences.createdAt,
        updatedAt: customerPreferences.updatedAt,
        catalogueName: products.name,
        cataloguePackSize: products.packSize,
      })
      .from(customerPreferences)
      .leftJoin(products, eq(customerPreferences.productId, products.id))
      .where(
        and(
          eq(customerPreferences.storeId, params.storeId),
          eq(customerPreferences.customerId, params.customerId),
        ),
      )
      .orderBy(desc(customerPreferences.confidence), desc(customerPreferences.updatedAt));

    return rows.map((r) => ({
      id: r.id,
      storeId: r.storeId,
      customerId: r.customerId,
      preferenceType: r.preferenceType,
      key: r.key,
      value: r.catalogueName
        ? `${r.catalogueName}${r.cataloguePackSize ? ` (${r.cataloguePackSize})` : ''}`
        : r.value,
      productId: r.productId,
      confidence: r.confidence,
      lastReferencedAt: r.lastReferencedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  async updateCustomerPreference(params: {
    storeId: string;
    customerId: string;
    preferenceType: 'usual_item' | 'brand' | 'dietary' | 'delivery' | 'communication';
    key: string;
    value: string;
    productId?: string;
    confidence?: number;
  }) {
    await this.getCustomerProfile({ storeId: params.storeId, customerId: params.customerId });
    if (!params.key.trim() || !params.value.trim()) {
      throw new ValidationError('Preference key and value must not be empty');
    }

    const cleanKey = params.key.trim().toLowerCase();
    const confidence = params.confidence ?? 0.95;

    const [saved] = await this.db
      .insert(customerPreferences)
      .values({
        storeId: params.storeId,
        customerId: params.customerId,
        preferenceType: params.preferenceType,
        key: cleanKey,
        value: params.value.trim(),
        productId: params.productId ?? null,
        confidence,
        lastReferencedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          customerPreferences.storeId,
          customerPreferences.customerId,
          customerPreferences.preferenceType,
          customerPreferences.key,
        ],
        set: {
          value: params.value.trim(),
          productId: params.productId ?? null,
          confidence,
          lastReferencedAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();

    await this.db.insert(auditLogs).values({
      storeId: params.storeId,
      actorType: 'mcp_tool',
      actorId: 'customers-mcp',
      action: 'CUSTOMER_PREFERENCE_UPDATED',
      entityType: 'customer_preference',
      entityId: saved!.id,
      metadataJson: { customerId: params.customerId, key: cleanKey },
    });

    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.CUSTOMER_MEMORY_UPDATED, {
      storeId: params.storeId,
      customerId: params.customerId,
      memoryType: params.preferenceType,
      key: cleanKey,
      value: params.value.trim(),
    });

    return saved!;
  }

  async getLastPurchasedProduct(params: { storeId: string; customerId: string; query: string }) {
    await this.getCustomerProfile({ storeId: params.storeId, customerId: params.customerId });
    const q = params.query.trim().toLowerCase();
    if (!q) {
      throw new ValidationError('Query is required to match last purchased product');
    }

    // 1. Authoritative completed orders (confirmed / fulfilled) newest first
    const completedOrderRows = await this.db
      .select({
        productId: products.id,
        productName: products.name,
        brand: products.brand,
        categoryName: productCategories.name,
        packSize: products.packSize,
        unit: products.unit,
        pricePaise: products.pricePaise,
        quantityOnHand: inventory.quantityOnHand,
        isActive: products.isActive,
        lastQuantity: orderItems.quantity,
        lastPurchasedAt: sql<Date>`coalesce(${orders.confirmedAt}, ${orders.createdAt})`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(products, eq(orderItems.productId, products.id))
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(
        and(
          eq(orders.storeId, params.storeId),
          eq(orders.customerId, params.customerId),
          inArray(orders.status, ['confirmed', 'fulfilled']),
        ),
      )
      .orderBy(desc(orders.confirmedAt), desc(orders.createdAt))
      .limit(50);

    // 2. Aggregated customer_purchase_history (covers seeded + completed orders)
    const historyRows = await this.db
      .select({
        productId: products.id,
        productName: products.name,
        brand: products.brand,
        categoryName: productCategories.name,
        packSize: products.packSize,
        unit: products.unit,
        pricePaise: products.pricePaise,
        quantityOnHand: inventory.quantityOnHand,
        isActive: products.isActive,
        purchaseCount: customerPurchaseHistory.purchaseCount,
        lastQuantity: customerPurchaseHistory.lastQuantity,
        lastPurchasedAt: customerPurchaseHistory.lastPurchasedAt,
      })
      .from(customerPurchaseHistory)
      .innerJoin(products, eq(customerPurchaseHistory.productId, products.id))
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(
        and(
          eq(customerPurchaseHistory.storeId, params.storeId),
          eq(customerPurchaseHistory.customerId, params.customerId),
        ),
      )
      .orderBy(desc(customerPurchaseHistory.lastPurchasedAt));

    const mergedByProduct = new Map<
      string,
      (typeof historyRows)[number] & { isOutOfStock: boolean }
    >();

    for (const h of historyRows) {
      mergedByProduct.set(h.productId, {
        ...h,
        isOutOfStock: h.quantityOnHand <= 0 || !h.isActive,
      });
    }
    for (const o of completedOrderRows) {
      const existing = mergedByProduct.get(o.productId);
      const orderTs = new Date(o.lastPurchasedAt).getTime();
      const existingTs = existing ? new Date(existing.lastPurchasedAt).getTime() : 0;
      if (!existing || orderTs >= existingTs) {
        mergedByProduct.set(o.productId, {
          productId: o.productId,
          productName: o.productName,
          brand: o.brand,
          categoryName: o.categoryName,
          packSize: o.packSize,
          unit: o.unit,
          pricePaise: o.pricePaise,
          quantityOnHand: o.quantityOnHand,
          isActive: o.isActive,
          purchaseCount: existing?.purchaseCount ?? 1,
          lastQuantity: o.lastQuantity,
          lastPurchasedAt: new Date(o.lastPurchasedAt),
          isOutOfStock: o.quantityOnHand <= 0 || !o.isActive,
        });
      }
    }

    const chronological = [...mergedByProduct.values()].sort(
      (a, b) => new Date(b.lastPurchasedAt).getTime() - new Date(a.lastPurchasedAt).getTime(),
    );

    const aliases = await this.db
      .select({ productId: productAliases.productId, alias: productAliases.alias })
      .from(productAliases)
      .where(eq(productAliases.storeId, params.storeId));

    const aliasMap = new Map<string, string[]>();
    for (const a of aliases) {
      const list = aliasMap.get(a.productId) ?? [];
      list.push(a.alias.toLowerCase());
      aliasMap.set(a.productId, list);
    }

    const FILLER_TOKENS = new Set([
      'oo',
      'last',
      'time',
      'wala',
      'wali',
      'wale',
      'woh',
      'jo',
      'pichli',
      'pichhli',
      'baar',
      'liya',
      'liye',
      'tha',
      'thi',
      'phir',
      'se',
      'kardo',
      'kar',
      'do',
      'de',
      'dena',
      'dijiye',
      'bhaiya',
      'bhai',
      'same',
      'again',
      'give',
      'me',
      'the',
      'i',
      'bought',
      'purchased',
      'ka',
      'ki',
      'ke',
      'mera',
      'meri',
      'my',
      'usual',
      'favourite',
      'favorite',
      'which',
      'did',
      'week',
      'kya',
      'kaunsa',
      'wahi',
      'chahiye',
      'beku',
      'kodi',
    ]);

    const SYNONYMS: Record<string, string[]> = {
      biscuits: ['biscuit'],
      doodh: ['milk', 'dairy'],
      haalu: ['milk', 'dairy'],
      sabun: ['soap'],
      tel: ['oil'],
      namak: ['salt'],
      chawal: ['rice'],
      aata: ['atta'],
    };

    const rawTokens = q
      .replace(/[^a-z0-9\s&]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    const meaningfulTokens = rawTokens
      .filter((t) => !FILLER_TOKENS.has(t))
      .flatMap((t) => [t, ...(SYNONYMS[t] ?? [])]);

    const tokensToMatch = meaningfulTokens.length > 0 ? meaningfulTokens : [q];

    const scoredMatches = chronological
      .map((row) => {
        const prodAliases = aliasMap.get(row.productId) ?? [];
        const searchable = [
          row.productName.toLowerCase(),
          (row.brand ?? '').toLowerCase(),
          row.categoryName.toLowerCase(),
          ...prodAliases,
        ];

        const exactPhrase = searchable.some((s) => s.includes(q));
        const tokenHits = tokensToMatch.reduce(
          (hits, tok) => (searchable.some((s) => s.includes(tok)) ? hits + 1 : hits),
          0,
        );
        const score = (exactPhrase ? 100 : 0) + tokenHits;
        return { row, score };
      })
      .filter((entry) => entry.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          new Date(b.row.lastPurchasedAt).getTime() - new Date(a.row.lastPurchasedAt).getTime(),
      );

    const matches = scoredMatches.map((e) => e.row);

    const mostFrequentMatch =
      [...matches].sort(
        (a, b) =>
          b.purchaseCount - a.purchaseCount ||
          new Date(b.lastPurchasedAt).getTime() - new Date(a.lastPurchasedAt).getTime(),
      )[0] ?? null;

    return {
      query: params.query,
      found: matches.length > 0,
      bestMatch: matches[0] ?? null,
      mostFrequentMatch,
      allMatches: matches,
    };
  }

  async getCustomerMemorySummary(params: { storeId: string; customerId: string }) {
    const history = await this.getPurchaseHistory({
      storeId: params.storeId,
      customerId: params.customerId,
      limit: 50,
    });
    const explicitPreferences = await this.getCustomerPreferences({
      storeId: params.storeId,
      customerId: params.customerId,
    });

    const byRecency = [...history].sort(
      (a, b) => new Date(b.lastPurchasedAt).getTime() - new Date(a.lastPurchasedAt).getTime(),
    );
    const byFrequency = [...history].sort(
      (a, b) =>
        b.purchaseCount - a.purchaseCount ||
        new Date(b.lastPurchasedAt).getTime() - new Date(a.lastPurchasedAt).getTime(),
    );

    const lastPurchasedProduct = byRecency[0] ?? null;
    const lastPurchasedBiscuit =
      byRecency.find(
        (h) =>
          h.categoryName.toLowerCase().includes('biscuit') ||
          h.productName.toLowerCase().includes('biscuit'),
      ) ?? null;

    const brandCounts = new Map<string, number>();
    const categoryCounts = new Map<string, number>();
    for (const h of history) {
      if (h.brand) {
        brandCounts.set(h.brand, (brandCounts.get(h.brand) ?? 0) + h.purchaseCount);
      }
      categoryCounts.set(
        h.categoryName,
        (categoryCounts.get(h.categoryName) ?? 0) + h.purchaseCount,
      );
    }

    const favouriteBrands = [...brandCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([brand, purchaseCount]) => ({ brand, purchaseCount }));

    const favouriteCategories = [...categoryCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([categoryName, purchaseCount]) => ({ categoryName, purchaseCount }));

    return {
      lastPurchasedProduct,
      lastPurchasedBiscuit,
      frequentProducts: byFrequency.slice(0, 5),
      favouriteBrands,
      favouriteCategories,
      explicitPreferences,
    };
  }

  async deleteCustomerPreference(params: {
    storeId: string;
    customerId: string;
    preferenceId: string;
  }) {
    const [deleted] = await this.db
      .delete(customerPreferences)
      .where(
        and(
          eq(customerPreferences.id, params.preferenceId),
          eq(customerPreferences.storeId, params.storeId),
          eq(customerPreferences.customerId, params.customerId),
        ),
      )
      .returning();

    if (!deleted) throw new NotFoundError('Preference not found');
    return deleted;
  }

  async getRepeatOrderSuggestion(params: {
    storeId: string;
    customerId: string;
    dayOfWeek?: string;
  }) {
    await this.getCustomerProfile({ storeId: params.storeId, customerId: params.customerId });

    // Check confirmed orders for this customer (optionally filtered by day of week like "sunday")
    const pastOrders = await this.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.storeId, params.storeId),
          eq(orders.customerId, params.customerId),
          eq(orders.status, 'confirmed'),
        ),
      )
      .orderBy(desc(orders.confirmedAt))
      .limit(10);

    let matchedOrder = pastOrders[0] ?? null;
    if (params.dayOfWeek && pastOrders.length > 0) {
      const targetDay = params.dayOfWeek.trim().toLowerCase();
      const dayMatch = pastOrders.find((o) => {
        if (!o.confirmedAt) return false;
        const dayName = o.confirmedAt
          .toLocaleDateString('en-US', { weekday: 'long' })
          .toLowerCase();
        return dayName === targetDay;
      });
      if (dayMatch) matchedOrder = dayMatch;
    }

    if (matchedOrder) {
      const items = await this.db
        .select({
          productId: orderItems.productId,
          productName: orderItems.productNameSnapshot,
          quantity: orderItems.quantity,
          unitPricePaise: products.pricePaise,
          availableQty: inventory.quantityOnHand,
        })
        .from(orderItems)
        .innerJoin(products, eq(orderItems.productId, products.id))
        .innerJoin(inventory, eq(inventory.productId, products.id))
        .where(eq(orderItems.orderId, matchedOrder.id));

      return {
        source: 'past_order' as const,
        orderNumber: matchedOrder.orderNumber,
        confirmedAt: matchedOrder.confirmedAt,
        items,
      };
    }

    // Fallback to top frequent items from customer_purchase_history (never fabricated!)
    const topItems = await this.getRecentPurchases({
      storeId: params.storeId,
      customerId: params.customerId,
      limit: 5,
    });

    return {
      source: topItems.length > 0 ? ('frequent_purchases' as const) : ('none' as const),
      orderNumber: null,
      confirmedAt: null,
      items: topItems.map((t) => ({
        productId: t.productId,
        productName: t.productName,
        quantity: t.lastQuantity,
        unitPricePaise: t.currentPricePaise,
        availableQty: t.availableQty,
      })),
    };
  }

  async getCustomerInsights(params: { storeId: string; customerId: string }) {
    const [profile, history, preferences, repeatSuggestion] = await Promise.all([
      this.getCustomerProfile(params),
      this.getPurchaseHistory({ ...params, limit: 20 }),
      this.getCustomerPreferences(params),
      this.getRepeatOrderSuggestion(params),
    ]);

    const brandCounts = new Map<string, number>();
    for (const h of history) {
      if (h.brand) {
        brandCounts.set(h.brand, (brandCounts.get(h.brand) ?? 0) + h.purchaseCount);
      }
    }
    const favouriteBrands = [...brandCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([brand, count]) => ({ brand, purchaseCount: count }));

    return {
      profile,
      favouriteBrands,
      topProducts: history.slice(0, 5),
      preferences,
      repeatSuggestion,
    };
  }
}
