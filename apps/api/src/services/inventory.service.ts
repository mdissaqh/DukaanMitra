import {
  and,
  asc,
  eq,
  inArray,
  sql,
  products,
  productCategories,
  productAliases,
  productSubstitutions,
  inventory,
  inventoryBatches,
  inventoryMovements,
  lowStockAlerts,
  auditLogs,
  purchaseOrders,
  purchaseOrderItems,
  type Database,
} from '@dukaanmitra/database';
import {
  DEFAULT_LOW_STOCK_THRESHOLD,
  SOCKET_EVENTS,
  daysUntilExpiryKolkata,
  getKolkataTodayDateString,
  type UserRole,
} from '@dukaanmitra/shared';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../lib/errors.js';
import type { SocketService } from '../realtime/socket.js';
import { BatchService } from './batch.service.js';

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[m]![n]!;
}

export class InventoryService {
  private onLowStockHook?: (params: {
    storeId: string;
    productIds: string[];
  }) => Promise<unknown[]>;

  constructor(
    private readonly db: Database,
    private readonly socketService: SocketService,
  ) {}

  setOnLowStockHook(
    hook: (params: { storeId: string; productIds: string[] }) => Promise<unknown[]>,
  ) {
    this.onLowStockHook = hook;
  }

  async searchProducts(params: { storeId: string; query: string; limit?: number }) {
    const limit = Math.min(Math.max(params.limit ?? 10, 1), 200);
    const q = params.query.trim().toLowerCase();

    const rows = await this.db
      .select({
        productId: products.id,
        sku: products.sku,
        barcode: products.barcode,
        name: products.name,
        brand: products.brand,
        categoryId: products.categoryId,
        categoryName: productCategories.name,
        unit: products.unit,
        packSize: products.packSize,
        pricePaise: products.pricePaise,
        gstRateBps: products.gstRateBps,
        imageUrl: products.imageUrl,
        imageUrls: products.imageUrls,
        imageSource: products.imageSource,
        quantityOnHand: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
        targetStockQty: inventory.targetStockQty,
        autoReorderEnabled: inventory.autoReorderEnabled,
      })
      .from(products)
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(and(eq(products.storeId, params.storeId), eq(products.isActive, true)));

    const aliases = await this.db
      .select({
        productId: productAliases.productId,
        alias: productAliases.alias,
      })
      .from(productAliases)
      .where(eq(productAliases.storeId, params.storeId));

    const aliasMap = new Map<string, string[]>();
    for (const row of aliases) {
      const list = aliasMap.get(row.productId) ?? [];
      list.push(row.alias.toLowerCase());
      aliasMap.set(row.productId, list);
    }

    if (!q) {
      return rows.slice(0, limit).map((r) => ({ ...r, aliases: aliasMap.get(r.productId) ?? [] }));
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = rows
      .map((row) => {
        const prodAliases = aliasMap.get(row.productId) ?? [];
        const haystacks = [
          row.name.toLowerCase(),
          (row.brand ?? '').toLowerCase(),
          row.sku.toLowerCase(),
          row.categoryName.toLowerCase(),
          ...prodAliases,
        ];

        let score = 0;
        for (const h of haystacks) {
          if (h === q) score += 100;
          else if (h.includes(q)) score += 60;
          for (const tok of tokens) {
            if (h.includes(tok)) score += 20;
            else {
              for (const word of h.split(/\s+/)) {
                if (word.length >= 3 && tok.length >= 3 && levenshtein(word, tok) <= 2) {
                  score += 12;
                }
              }
            }
          }
        }
        return { ...row, aliases: prodAliases, score };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ score: _score, ...rest }) => rest);

    return scored;
  }

  async getProductDetails(params: { storeId: string; productId?: string; sku?: string }) {
    if (!params.productId && !params.sku) {
      throw new ValidationError('Either productId or sku must be provided');
    }

    const condition = params.productId
      ? and(eq(products.storeId, params.storeId), eq(products.id, params.productId))
      : and(eq(products.storeId, params.storeId), eq(products.sku, params.sku!));

    const [row] = await this.db
      .select({
        productId: products.id,
        sku: products.sku,
        barcode: products.barcode,
        name: products.name,
        brand: products.brand,
        categoryId: products.categoryId,
        categoryName: productCategories.name,
        unit: products.unit,
        packSize: products.packSize,
        pricePaise: products.pricePaise,
        gstRateBps: products.gstRateBps,
        imageUrl: products.imageUrl,
        imageUrls: products.imageUrls,
        imageSource: products.imageSource,
        isActive: products.isActive,
        quantityOnHand: inventory.quantityOnHand,
        reservedQuantity: inventory.reservedQuantity,
        reorderLevel: inventory.reorderLevel,
        targetStockQty: inventory.targetStockQty,
        reorderQuantity: inventory.reorderQuantity,
        autoReorderEnabled: inventory.autoReorderEnabled,
      })
      .from(products)
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(condition)
      .limit(1);

    if (!row) {
      throw new NotFoundError('Product not found in this store');
    }

    const aliases = await this.db
      .select({ alias: productAliases.alias, language: productAliases.language })
      .from(productAliases)
      .where(and(eq(productAliases.storeId, params.storeId), eq(productAliases.productId, row.productId)));

    return { ...row, aliases };
  }

  async checkStock(params: {
    storeId: string;
    items: Array<{ productId: string; requestedQty: number }>;
  }) {
    if (params.items.length === 0) {
      throw new ValidationError('At least one item is required for stock check');
    }

    const ids = params.items.map((i) => i.productId);
    const rows = await this.db
      .select({
        productId: products.id,
        name: products.name,
        unit: products.unit,
        packSize: products.packSize,
        pricePaise: products.pricePaise,
        quantityOnHand: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
      })
      .from(products)
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(and(eq(products.storeId, params.storeId), inArray(products.id, ids)));

    const map = new Map(rows.map((r) => [r.productId, r]));

    return params.items.map((req) => {
      const prod = map.get(req.productId);
      if (!prod) {
        return {
          productId: req.productId,
          name: 'Unknown product',
          unit: 'piece',
          availableQty: 0,
          requestedQty: req.requestedQty,
          status: 'unavailable' as const,
          shortfallQty: req.requestedQty,
        };
      }

      const availableQty = prod.quantityOnHand;
      const status =
        availableQty >= req.requestedQty
          ? ('available' as const)
          : availableQty > 0
            ? ('partially_available' as const)
            : ('unavailable' as const);

      return {
        productId: prod.productId,
        name: prod.name,
        unit: prod.unit,
        packSize: prod.packSize,
        pricePaise: prod.pricePaise,
        availableQty,
        requestedQty: req.requestedQty,
        status,
        shortfallQty: Math.max(0, req.requestedQty - availableQty),
      };
    });
  }

  async listLowStockProducts(params: { storeId: string }) {
    const rows = await this.db
      .select({
        productId: products.id,
        sku: products.sku,
        name: products.name,
        unit: products.unit,
        packSize: products.packSize,
        pricePaise: products.pricePaise,
        quantityOnHand: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
        reorderQuantity: inventory.reorderQuantity,
      })
      .from(inventory)
      .innerJoin(products, eq(inventory.productId, products.id))
      .where(
        and(
          eq(inventory.storeId, params.storeId),
          eq(products.isActive, true),
          sql`${inventory.quantityOnHand} <= ${inventory.reorderLevel}`,
        ),
      )
      .orderBy(asc(inventory.quantityOnHand));

    // Enrich with 7-day sales velocity
    const velocityRows = await this.db.execute(
      sql`SELECT product_id, coalesce(sum(abs(delta_quantity)), 0)::int AS sold_7d
          FROM inventory_movements
          WHERE store_id = ${params.storeId}
            AND reason = 'order_confirmed'
            AND created_at >= now() - interval '7 days'
          GROUP BY product_id`,
    );
    const velMap = new Map<string, number>();
    for (const v of velocityRows as unknown as Array<{ product_id: string; sold_7d: number }>) {
      velMap.set(v.product_id, Number(v.sold_7d));
    }

    return rows.map((r) => {
      const sold7d = velMap.get(r.productId) ?? 0;
      const dailyVelocity = Number((sold7d / 7).toFixed(2));
      const preferredMaxStock = r.reorderLevel + r.reorderQuantity;
      const recommendedReorderQty = Math.max(
        r.reorderQuantity,
        preferredMaxStock - r.quantityOnHand,
      );
      return {
        ...r,
        preferredMaxStock,
        soldLast7Days: sold7d,
        dailyVelocity,
        recommendedReorderQty,
      };
    });
  }

  async listAlerts(params: { storeId: string; status?: string }) {
    const cond = params.status
      ? and(eq(lowStockAlerts.storeId, params.storeId), eq(lowStockAlerts.status, params.status))
      : eq(lowStockAlerts.storeId, params.storeId);

    return this.db
      .select({
        id: lowStockAlerts.id,
        productId: lowStockAlerts.productId,
        productName: products.name,
        sku: products.sku,
        currentQty: lowStockAlerts.currentQty,
        reorderLevel: lowStockAlerts.reorderLevel,
        status: lowStockAlerts.status,
        createdAt: lowStockAlerts.createdAt,
        resolvedAt: lowStockAlerts.resolvedAt,
      })
      .from(lowStockAlerts)
      .innerJoin(products, eq(lowStockAlerts.productId, products.id))
      .where(cond)
      .orderBy(asc(lowStockAlerts.currentQty));
  }

  async acknowledgeAlert(params: { storeId: string; alertId: string; actorId: string }) {
    const [updated] = await this.db
      .update(lowStockAlerts)
      .set({ status: 'acknowledged', updatedAt: new Date() })
      .where(and(eq(lowStockAlerts.id, params.alertId), eq(lowStockAlerts.storeId, params.storeId)))
      .returning();

    if (!updated) throw new NotFoundError('Low-stock alert not found');

    await this.db.insert(auditLogs).values({
      storeId: params.storeId,
      actorType: 'owner',
      actorId: params.actorId,
      action: 'LOW_STOCK_ALERT_ACKNOWLEDGED',
      entityType: 'low_stock_alert',
      entityId: updated.id,
    });

    return updated;
  }

  async findSubstitutes(params: {
    storeId: string;
    productId: string;
    requestedQty?: number;
    customerId?: string;
  }) {
    const minQty = params.requestedQty ?? 1;
    const original = await this.getProductDetails({
      storeId: params.storeId,
      productId: params.productId,
    });

    const explicitSubs = await this.db
      .select({
        productId: products.id,
        sku: products.sku,
        name: products.name,
        brand: products.brand,
        unit: products.unit,
        packSize: products.packSize,
        pricePaise: products.pricePaise,
        imageUrl: products.imageUrl,
        quantityOnHand: inventory.quantityOnHand,
        priority: productSubstitutions.priority,
        reason: productSubstitutions.reason,
      })
      .from(productSubstitutions)
      .innerJoin(products, eq(productSubstitutions.substituteProductId, products.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(
        and(
          eq(productSubstitutions.storeId, params.storeId),
          eq(productSubstitutions.productId, params.productId),
          eq(products.isActive, true),
          sql`${inventory.quantityOnHand} >= ${minQty}`,
        ),
      )
      .orderBy(asc(productSubstitutions.priority));

    const seenIds = new Set(explicitSubs.map((s) => s.productId));
    seenIds.add(params.productId);

    const categoryFallbacks = await this.db
      .select({
        productId: products.id,
        sku: products.sku,
        name: products.name,
        brand: products.brand,
        unit: products.unit,
        packSize: products.packSize,
        pricePaise: products.pricePaise,
        imageUrl: products.imageUrl,
        quantityOnHand: inventory.quantityOnHand,
      })
      .from(products)
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(
        and(
          eq(products.storeId, params.storeId),
          eq(products.categoryId, original.categoryId),
          eq(products.isActive, true),
          sql`${inventory.quantityOnHand} >= ${minQty}`,
        ),
      )
      .limit(8);

    // Optional customer brand/purchase history boost
    let preferredBrands = new Set<string>();
    let previouslyBoughtIds = new Set<string>();
    if (params.customerId) {
      const historyRows = await this.db.execute(
        sql`SELECT p.id, p.brand FROM customer_purchase_history cph
            INNER JOIN products p ON p.id = cph.product_id
            WHERE cph.store_id = ${params.storeId} AND cph.customer_id = ${params.customerId}`,
      );
      for (const r of historyRows as unknown as Array<{ id: string; brand: string | null }>) {
        previouslyBoughtIds.add(r.id);
        if (r.brand) preferredBrands.add(r.brand.toLowerCase());
      }
    }

    const candidates = [
      ...explicitSubs.map((s) => ({
        ...s,
        priceDifferencePaise: s.pricePaise - original.pricePaise,
        source: 'configured_substitute' as const,
      })),
      ...categoryFallbacks
        .filter((f) => !seenIds.has(f.productId))
        .map((f, idx) => ({
          ...f,
          priority: 100 + idx,
          reason: `Same category (${original.categoryName}) alternative in stock`,
          priceDifferencePaise: f.pricePaise - original.pricePaise,
          source: 'category_alternative' as const,
        })),
    ];

    const ranked = candidates
      .map((c) => {
        let rankScore = c.source === 'configured_substitute' ? 1000 - c.priority * 10 : 500;
        const sameBrand =
          Boolean(original.brand && c.brand) &&
          original.brand!.toLowerCase() === c.brand!.toLowerCase();
        const matchesCustomerPref =
          previouslyBoughtIds.has(c.productId) ||
          Boolean(c.brand && preferredBrands.has(c.brand.toLowerCase()));

        if (sameBrand) rankScore += 80;
        if (c.unit === original.unit) rankScore += 40;
        if (c.packSize && original.packSize && c.packSize === original.packSize) rankScore += 50;
        if (matchesCustomerPref) rankScore += 120;
        // Closer price scores higher
        rankScore -= Math.min(200, Math.round(Math.abs(c.priceDifferencePaise) / 100));

        return {
          ...c,
          matchesCustomerPreference: matchesCustomerPref,
          rankScore,
        };
      })
      .sort((a, b) => b.rankScore - a.rankScore)
      .map(({ rankScore: _score, ...rest }) => rest);

    return {
      originalProduct: {
        productId: original.productId,
        name: original.name,
        categoryName: original.categoryName,
        unit: original.unit,
        packSize: original.packSize,
        pricePaise: original.pricePaise,
        quantityOnHand: original.quantityOnHand,
      },
      substitutes: ranked,
    };
  }

  async adjustInventory(params: {
    storeId: string;
    productId: string;
    deltaQuantity: number;
    reason: string;
    actorId: string;
    actorRole: UserRole;
    expiryDate?: string | null;
    batchNumber?: string;
    costPricePaise?: number;
  }) {
    if (!['owner', 'manager', 'staff'].includes(params.actorRole)) {
      throw new ForbiddenError('Not authorized to adjust inventory');
    }
    if (!params.reason.trim()) {
      throw new ValidationError('Adjustment reason is required');
    }
    if (!Number.isInteger(params.deltaQuantity) || params.deltaQuantity === 0) {
      throw new ValidationError('deltaQuantity must be a non-zero integer');
    }

    const result = await this.db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(inventory)
        .where(and(eq(inventory.storeId, params.storeId), eq(inventory.productId, params.productId)))
        .for('update');

      if (!inv) {
        throw new NotFoundError('Inventory record not found for this product');
      }

      const [prod] = await tx
        .select()
        .from(products)
        .where(and(eq(products.storeId, params.storeId), eq(products.id, params.productId)))
        .limit(1);

      if (!prod) throw new NotFoundError('Product not found');

      const batchService = new BatchService(this.db);
      let newQty = inv.quantityOnHand + params.deltaQuantity;
      if (newQty < 0) {
        throw new ConflictError(
          `Cannot adjust stock below 0 (current: ${inv.quantityOnHand}, delta: ${params.deltaQuantity})`,
        );
      }

      if (params.deltaQuantity > 0) {
        const today = getKolkataTodayDateString();
        const exp = params.expiryDate ? params.expiryDate.slice(0, 10) : null;
        const isExpired = exp !== null && daysUntilExpiryKolkata(exp, today) < 0;
        await tx.insert(inventoryBatches).values({
          storeId: params.storeId,
          productId: params.productId,
          batchNumber:
            params.batchNumber?.trim() ||
            `ADJ-${Date.now().toString(36).toUpperCase().slice(-6)}`,
          quantityReceived: params.deltaQuantity,
          quantityAvailable: params.deltaQuantity,
          receivedDate: today,
          expiryDate: exp,
          costPricePaise: params.costPricePaise ?? null,
          status: isExpired ? 'expired' : 'active',
          isOpeningStock: false,
        });
        newQty = await batchService.syncInventoryFromBatches(tx, {
          storeId: params.storeId,
          productId: params.productId,
          referenceDate: today,
        });
      } else {
        const fefo = await batchService.allocateBatchesFEFO(tx, {
          storeId: params.storeId,
          productId: params.productId,
          quantity: Math.abs(params.deltaQuantity),
        });
        if (fefo.remainingSellable >= 0) {
          newQty = fefo.remainingSellable;
        } else {
          await tx
            .update(inventory)
            .set({ quantityOnHand: newQty, updatedAt: new Date() })
            .where(eq(inventory.id, inv.id));
        }
      }

      await tx.insert(inventoryMovements).values({
        storeId: params.storeId,
        productId: params.productId,
        deltaQuantity: params.deltaQuantity,
        balanceAfter: newQty,
        reason: 'manual_adjustment',
        referenceType: 'manual',
      });

      if (newQty <= inv.reorderLevel) {
        const [existingAlert] = await tx
          .select()
          .from(lowStockAlerts)
          .where(
            and(
              eq(lowStockAlerts.storeId, params.storeId),
              eq(lowStockAlerts.productId, params.productId),
              eq(lowStockAlerts.status, 'open'),
            ),
          )
          .limit(1);

        if (!existingAlert) {
          await tx.insert(lowStockAlerts).values({
            storeId: params.storeId,
            productId: params.productId,
            currentQty: newQty,
            reorderLevel: inv.reorderLevel,
            status: 'open',
          });
        } else {
          await tx
            .update(lowStockAlerts)
            .set({ currentQty: newQty, updatedAt: new Date() })
            .where(eq(lowStockAlerts.id, existingAlert.id));
        }
      } else {
        await tx
          .update(lowStockAlerts)
          .set({ status: 'resolved', resolvedAt: new Date(), updatedAt: new Date() })
          .where(
            and(
              eq(lowStockAlerts.storeId, params.storeId),
              eq(lowStockAlerts.productId, params.productId),
              eq(lowStockAlerts.status, 'open'),
            ),
          );
      }

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: params.actorRole === 'owner' ? 'owner' : 'staff',
        actorId: params.actorId,
        action: 'INVENTORY_ADJUSTED',
        entityType: 'inventory',
        entityId: params.productId,
        metadataJson: {
          previousQty: inv.quantityOnHand,
          deltaQuantity: params.deltaQuantity,
          newQty,
          reason: params.reason,
        },
      });

      return {
        productId: prod.id,
        name: prod.name,
        previousQty: inv.quantityOnHand,
        newQty,
        reorderLevel: inv.reorderLevel,
        crossedLowStock: newQty < DEFAULT_LOW_STOCK_THRESHOLD || newQty <= inv.reorderLevel,
      };
    });

    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.INVENTORY_UPDATED, {
      storeId: params.storeId,
      productId: result.productId,
      name: result.name,
      stockQty: result.newQty,
      reorderLevel: result.reorderLevel,
      reason: params.reason,
    });

    if (result.crossedLowStock) {
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.INVENTORY_LOW_STOCK, {
        storeId: params.storeId,
        productId: result.productId,
        name: result.name,
        stockQty: result.newQty,
        reorderLevel: result.reorderLevel,
      });
    }

    if (result.newQty < DEFAULT_LOW_STOCK_THRESHOLD && this.onLowStockHook) {
      await this.onLowStockHook({
        storeId: params.storeId,
        productIds: [result.productId],
      });
    }

    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
      storeId: params.storeId,
      reason: 'inventory_adjusted',
    });

    return result;
  }

  async getInventorySummary(params: { storeId: string }) {
    const [summary] = await this.db
      .select({
        totalSkus: sql<number>`count(*)::int`,
        totalUnits: sql<number>`coalesce(sum(${inventory.quantityOnHand}), 0)::int`,
        lowStockCount: sql<number>`count(*) filter (where ${inventory.quantityOnHand} > 0 and ${inventory.quantityOnHand} <= ${inventory.reorderLevel})::int`,
        outOfStockCount: sql<number>`count(*) filter (where ${inventory.quantityOnHand} = 0)::int`,
        totalValuationPaise: sql<number>`coalesce(sum(${inventory.quantityOnHand} * ${products.pricePaise}), 0)::bigint`,
      })
      .from(inventory)
      .innerJoin(products, eq(inventory.productId, products.id))
      .where(and(eq(inventory.storeId, params.storeId), eq(products.isActive, true)));

    return {
      totalSkus: summary?.totalSkus ?? 0,
      totalUnits: summary?.totalUnits ?? 0,
      lowStockCount: summary?.lowStockCount ?? 0,
      outOfStockCount: summary?.outOfStockCount ?? 0,
      totalValuationPaise: Number(summary?.totalValuationPaise ?? 0),
    };
  }

  async getInventoryMovements(params: { storeId: string; productId?: string; limit?: number }) {
    const cond = params.productId
      ? and(
          eq(inventoryMovements.storeId, params.storeId),
          eq(inventoryMovements.productId, params.productId),
        )
      : eq(inventoryMovements.storeId, params.storeId);

    return this.db
      .select({
        id: inventoryMovements.id,
        productId: inventoryMovements.productId,
        productName: products.name,
        deltaQuantity: inventoryMovements.deltaQuantity,
        balanceAfter: inventoryMovements.balanceAfter,
        reason: inventoryMovements.reason,
        referenceType: inventoryMovements.referenceType,
        referenceId: inventoryMovements.referenceId,
        createdAt: inventoryMovements.createdAt,
      })
      .from(inventoryMovements)
      .innerJoin(products, eq(inventoryMovements.productId, products.id))
      .where(cond)
      .orderBy(sql`${inventoryMovements.createdAt} desc`)
      .limit(params.limit ?? 30);
  }

  async receivePurchaseOrderItems(params: {
    storeId: string;
    purchaseOrderId: string;
    items?: Array<{
      productId: string;
      receivedQuantity: number;
      batches?: Array<{
        batchNumber?: string;
        quantity: number;
        expiryDate?: string | null;
      }>;
    }>;
    actorId: string;
  }) {
    const now = new Date();

    const txResult = await this.db.transaction(async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.storeId, params.storeId),
            eq(purchaseOrders.id, params.purchaseOrderId),
          ),
        )
        .for('update');

      if (!po) throw new NotFoundError('Purchase order not found');
      if (po.status === 'RECEIVED') {
        return {
          alreadyReceived: true as const,
          poNumber: po.poNumber,
          receivedItems: [] as Array<{
            productId: string;
            productName: string;
            receivedDelta: number;
            newStockQty: number;
            reorderLevel: number;
          }>,
        };
      }

      const poItems = await tx
        .select()
        .from(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.storeId, params.storeId),
            eq(purchaseOrderItems.purchaseOrderId, po.id),
          ),
        )
        .orderBy(purchaseOrderItems.productId);

      if (poItems.length === 0) {
        throw new ValidationError('Purchase order has no standardized items to receive');
      }

      const overrideMap = new Map(
        (params.items ?? []).map((i) => [i.productId, i]),
      );

      const batchService = new BatchService(this.db);
      const today = getKolkataTodayDateString();

      const receivedItems: Array<{
        productId: string;
        productName: string;
        receivedDelta: number;
        newStockQty: number;
        reorderLevel: number;
        batchesCreated: number;
        expiredRejectedQty: number;
      }> = [];

      let allItemsFullyReceived = true;

      for (const item of poItems) {
        const targetApproved =
          item.approvedQuantity > 0 ? item.approvedQuantity : item.requestedQuantity;
        const maxRemaining = Math.max(0, targetApproved - item.receivedQuantity);
        const override = overrideMap.get(item.productId);
        const requestedReceive = override ? override.receivedQuantity : maxRemaining;

        if (requestedReceive < 0 || requestedReceive > maxRemaining) {
          throw new ValidationError(
            `Invalid receivedQuantity for ${item.productNameSnapshot}: max remaining is ${maxRemaining}`,
          );
        }

        if (requestedReceive === 0) {
          if (item.receivedQuantity < targetApproved) {
            allItemsFullyReceived = false;
          }
          continue;
        }

        const [inv] = await tx
          .select()
          .from(inventory)
          .where(
            and(eq(inventory.storeId, params.storeId), eq(inventory.productId, item.productId)),
          )
          .for('update');

        if (!inv) {
          throw new NotFoundError(`Inventory record missing for product ${item.productId}`);
        }

        // Resolve supplier batches: explicit receipt batches > PO supplierBatchesJson > single undated batch
        const candidateBatches =
          override?.batches && override.batches.length > 0
            ? override.batches
            : Array.isArray(item.supplierBatchesJson) &&
                item.supplierBatchesJson.length > 0 &&
                requestedReceive === targetApproved &&
                item.receivedQuantity === 0
              ? item.supplierBatchesJson
              : [
                  {
                    batchNumber: `${po.poNumber}-${item.skuSnapshot}`,
                    quantity: requestedReceive,
                    expiryDate: null as string | null,
                  },
                ];

        const batchSum = candidateBatches.reduce((s, b) => s + b.quantity, 0);
        if (batchSum !== requestedReceive) {
          throw new ValidationError(
            `Sum of batch quantities (${batchSum}) must match receivedQuantity (${requestedReceive}) for ${item.productNameSnapshot}`,
          );
        }

        let sellableAdded = 0;
        let expiredRejectedQty = 0;

        for (let bIdx = 0; bIdx < candidateBatches.length; bIdx++) {
          const b = candidateBatches[bIdx]!;
          const exp = b.expiryDate ? b.expiryDate.slice(0, 10) : null;
          const isExpired = exp !== null && daysUntilExpiryKolkata(exp, today) < 0;

          const [createdBatch] = await tx
            .insert(inventoryBatches)
            .values({
              storeId: params.storeId,
              productId: item.productId,
              batchNumber:
                b.batchNumber?.trim() || `${po.poNumber}-${item.skuSnapshot}-B${bIdx + 1}`,
              quantityReceived: b.quantity,
              quantityAvailable: b.quantity,
              receivedDate: today,
              expiryDate: exp,
              costPricePaise: item.unitCostPaise,
              supplierId: po.supplierId,
              purchaseOrderId: po.id,
              status: isExpired ? 'expired' : 'active',
              isOpeningStock: false,
            })
            .returning();

          if (isExpired) {
            expiredRejectedQty += b.quantity;
            await tx.insert(auditLogs).values({
              storeId: params.storeId,
              actorType: 'system',
              actorId: params.actorId,
              action: 'EXPIRED_STOCK_FLAGGED',
              entityType: 'inventory_batch',
              entityId: createdBatch!.id,
              metadataJson: {
                productId: item.productId,
                productName: item.productNameSnapshot,
                purchaseOrderId: po.id,
                poNumber: po.poNumber,
                supplierId: po.supplierId,
                batchNumber: createdBatch!.batchNumber,
                expiryDate: exp,
                quantityAffected: b.quantity,
              },
            });
          } else {
            sellableAdded += b.quantity;
          }
        }

        const newQty = await batchService.syncInventoryFromBatches(tx, {
          storeId: params.storeId,
          productId: item.productId,
          referenceDate: today,
        });

        if (sellableAdded > 0) {
          await tx.insert(inventoryMovements).values({
            storeId: params.storeId,
            productId: item.productId,
            deltaQuantity: sellableAdded,
            balanceAfter: newQty,
            reason: 'PURCHASE_RECEIPT',
            referenceType: 'purchase_order',
            referenceId: po.id,
          });
        }

        if (newQty > inv.reorderLevel) {
          await tx
            .update(lowStockAlerts)
            .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
            .where(
              and(
                eq(lowStockAlerts.storeId, params.storeId),
                eq(lowStockAlerts.productId, item.productId),
                eq(lowStockAlerts.status, 'open'),
              ),
            );
        }

        const nextReceivedTotal = item.receivedQuantity + requestedReceive;
        if (nextReceivedTotal < targetApproved) {
          allItemsFullyReceived = false;
        }
        await tx
          .update(purchaseOrderItems)
          .set({
            receivedQuantity: nextReceivedTotal,
            status: nextReceivedTotal >= targetApproved ? 'RECEIVED' : 'PARTIALLY_RECEIVED',
            updatedAt: now,
          })
          .where(eq(purchaseOrderItems.id, item.id));

        receivedItems.push({
          productId: item.productId,
          productName: item.productNameSnapshot,
          receivedDelta: requestedReceive,
          newStockQty: newQty,
          reorderLevel: inv.reorderLevel,
          batchesCreated: candidateBatches.length,
          expiredRejectedQty,
        });
      }

      const existingTrace = Array.isArray(po.workflowTraceJson)
        ? (po.workflowTraceJson as Array<Record<string, unknown>>)
        : [];

      const nextTrace = [
        ...existingTrace,
        {
          step: 'GOODS_RECEIVED',
          label: `Received ${receivedItems.map((r) => `${r.receivedDelta}× ${r.productName}`).join(', ')}`,
          timestamp: now.toISOString(),
        },
        {
          step: 'INVENTORY_INCREMENTED',
          label: 'Inventory incremented atomically via PURCHASE_RECEIPT',
          timestamp: now.toISOString(),
        },
      ];

      await tx
        .update(purchaseOrders)
        .set({
          status: allItemsFullyReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED',
          receivedAt: allItemsFullyReceived ? now : po.receivedAt,
          workflowTraceJson: nextTrace,
          updatedAt: now,
        })
        .where(eq(purchaseOrders.id, po.id));

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: 'owner',
        actorId: params.actorId,
        action: 'PURCHASE_ORDER_RECEIVED',
        entityType: 'purchase_order',
        entityId: po.id,
        metadataJson: { poNumber: po.poNumber, receivedItems },
      });

      return {
        alreadyReceived: false as const,
        poNumber: po.poNumber,
        receivedItems,
      };
    });

    if (!txResult.alreadyReceived) {
      for (const item of txResult.receivedItems) {
        this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.INVENTORY_UPDATED, {
          storeId: params.storeId,
          productId: item.productId,
          name: item.productName,
          stockQty: item.newStockQty,
          reorderLevel: item.reorderLevel,
          reason: 'PURCHASE_RECEIPT',
        });
        this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.INVENTORY_MOVEMENT_CREATED, {
          storeId: params.storeId,
          productId: item.productId,
          name: item.productName,
          deltaQuantity: item.receivedDelta,
          balanceAfter: item.newStockQty,
          reason: 'PURCHASE_RECEIPT',
        });
      }

      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.SUPPLIER_PO_RECEIVED, {
        storeId: params.storeId,
        purchaseOrderId: params.purchaseOrderId,
        poNumber: txResult.poNumber,
        receivedItems: txResult.receivedItems,
      });
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.PURCHASE_ORDER_RECEIVED, {
        storeId: params.storeId,
        purchaseOrderId: params.purchaseOrderId,
        poNumber: txResult.poNumber,
        receivedItems: txResult.receivedItems,
      });
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.SUPPLIER_STOCK_REPLENISHED, {
        storeId: params.storeId,
        purchaseOrderId: params.purchaseOrderId,
        poNumber: txResult.poNumber,
        receivedItems: txResult.receivedItems,
      });
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.STORE_INSIGHTS_UPDATED, {
        storeId: params.storeId,
      });
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
        storeId: params.storeId,
        reason: 'purchase_order_received',
      });

      const stillLowIds = txResult.receivedItems
        .filter((i) => i.newStockQty < DEFAULT_LOW_STOCK_THRESHOLD)
        .map((i) => i.productId);
      if (stillLowIds.length > 0 && this.onLowStockHook) {
        await this.onLowStockHook({
          storeId: params.storeId,
          productIds: stillLowIds,
        });
      }
    }

    return txResult;
  }
}
