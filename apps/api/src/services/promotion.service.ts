import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  sql,
  stores,
  products,
  productCategories,
  inventory,
  inventoryBatches,
  promotions,
  orders,
  orderItems,
  auditLogs,
  type Database,
} from '@dukaanmitra/database';
import {
  calculateLineTotals,
  calculateOrderSummary,
  calculatePromotionalUnitPrice,
  daysUntilExpiryKolkata,
  getKolkataTodayDateString,
  type DiscountType,
  type PromotionType,
} from '@dukaanmitra/shared';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';

export interface EvaluatedOfferCard {
  offerKey: string;
  promotionId: string | null;
  promotionType: PromotionType;
  productId: string;
  productName: string;
  brand: string | null;
  categoryName: string | null;
  packSize: string | null;
  unit: string;
  imageUrl: string | null;
  imageUrls: string[];
  batchId: string | null;
  batchNumber: string | null;
  expiryDate: string | null;
  daysRemaining: number | null;
  unitsSoldInWindow: number;
  availableQty: number;
  originalPricePaise: number;
  promoPricePaise: number;
  savingsPaise: number;
  discountPercent: number;
  minCartSubtotalPaise: number;
  locked: boolean;
  amountToUnlockPaise: number;
}

export interface EvaluatedCartLine {
  productId: string;
  quantity: number;
  originalUnitPricePaise: number;
  promoDiscountPerUnitPaise: number;
  totalPromoDiscountPaise: number;
  finalUnitPricePaise: number;
  effectiveSubtotalPaise: number;
  promotionId: string | null;
  promotionType: PromotionType | null;
  promotionName: string | null;
  gstRateBps: number;
  taxPaise: number;
  lineTotalPaise: number;
  discountedUnits: number;
}

export interface CartPromotionsEvaluation {
  qualifyingSubtotalPaise: number;
  nearExpiryMinCartPaise: number;
  nearExpiryUnlocked: boolean;
  amountToUnlockPaise: number;
  lines: EvaluatedCartLine[];
  subtotalPaise: number;
  taxPaise: number;
  totalPromoSavingsPaise: number;
  totalPaise: number;
  nearExpiryOffers: EvaluatedOfferCard[];
  slowMovingOffers: EvaluatedOfferCard[];
}

export class PromotionService {
  constructor(private readonly db: Database) {}

  async getStorePromotionSnapshot(params: { storeId: string; referenceDate?: string }) {
    const today = params.referenceDate ?? getKolkataTodayDateString();

    const [store] = await this.db
      .select()
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);
    if (!store) throw new NotFoundError('Store not found');

    const [productRows, batchRows, campaignRows] = await Promise.all([
      this.db
        .select({
          id: products.id,
          sku: products.sku,
          name: products.name,
          brand: products.brand,
          categoryName: productCategories.name,
          unit: products.unit,
          packSize: products.packSize,
          pricePaise: products.pricePaise,
          gstRateBps: products.gstRateBps,
          imageUrl: products.imageUrl,
          imageUrls: products.imageUrls,
          quantityOnHand: inventory.quantityOnHand,
        })
        .from(products)
        .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
        .innerJoin(inventory, eq(inventory.productId, products.id))
        .where(and(eq(products.storeId, params.storeId), eq(products.isActive, true))),
      this.db
        .select()
        .from(inventoryBatches)
        .where(eq(inventoryBatches.storeId, params.storeId))
        .orderBy(
          sql`${inventoryBatches.expiryDate} IS NULL ASC`,
          asc(inventoryBatches.expiryDate),
          asc(inventoryBatches.createdAt),
        ),
      this.db
        .select()
        .from(promotions)
        .where(eq(promotions.storeId, params.storeId))
        .orderBy(asc(promotions.priority), desc(promotions.createdAt)),
    ]);

    // Deterministic sales velocity over store.slowMovingWindowDays
    const windowStart = new Date(Date.now() - store.slowMovingWindowDays * 86_400_000);
    const salesRows = await this.db
      .select({
        productId: orderItems.productId,
        unitsSold: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(
        and(
          eq(orders.storeId, params.storeId),
          inArray(orders.status, ['confirmed', 'fulfilled', 'CONFIRMED', 'COMPLETED']),
          gte(orders.confirmedAt, windowStart),
        ),
      )
      .groupBy(orderItems.productId);

    const salesMap = new Map(salesRows.map((r) => [r.productId, r.unitsSold]));
    const now = new Date();

    const activeCampaigns = campaignRows.filter((c) => {
      if (!c.isActive) return false;
      if (c.startsAt && c.startsAt > now) return false;
      if (c.endsAt && c.endsAt < now) return false;
      return true;
    });

    const batchesByProduct = new Map<string, typeof batchRows>();
    for (const b of batchRows) {
      const list = batchesByProduct.get(b.productId) ?? [];
      list.push(b);
      batchesByProduct.set(b.productId, list);
    }

    const nearExpiryByProduct = new Map<
      string,
      {
        batchId: string;
        batchNumber: string | null;
        expiryDate: string;
        daysRemaining: number;
        availableQty: number;
        promotionId: string | null;
        promotionName: string;
        discountType: DiscountType;
        discountValue: number;
        minCartSubtotalPaise: number;
        priority: number;
      }
    >();

    const expiredBatches: Array<{
      batchId: string;
      productId: string;
      productName: string;
      batchNumber: string | null;
      expiryDate: string;
      daysExpired: number;
      quantityAvailable: number;
    }> = [];

    const slowMovingByProduct = new Map<
      string,
      {
        promotionId: string | null;
        promotionName: string;
        discountType: DiscountType;
        discountValue: number;
        minCartSubtotalPaise: number;
        unitsSoldInWindow: number;
        availableQty: number;
        priority: number;
      }
    >();

    const prodMap = new Map(productRows.map((p) => [p.id, p]));

    for (const prod of productRows) {
      const pBatches = batchesByProduct.get(prod.id) ?? [];
      let sellableQty = 0;

      // Track earliest near-expiry batch only (never mark non-near-expiry batches as near-expiry)
      for (const b of pBatches) {
        const exp = b.expiryDate ? String(b.expiryDate).slice(0, 10) : null;
        const days = exp ? daysUntilExpiryKolkata(exp, today) : null;

        if (days !== null && days < 0) {
          if (b.quantityAvailable > 0) {
            expiredBatches.push({
              batchId: b.id,
              productId: prod.id,
              productName: prod.name,
              batchNumber: b.batchNumber,
              expiryDate: exp!,
              daysExpired: Math.abs(days),
              quantityAvailable: b.quantityAvailable,
            });
          }
          continue;
        }

        if (b.quantityAvailable > 0 && b.status === 'active') {
          sellableQty += b.quantityAvailable;
        }
      }

      // If no batch rows exist at all (legacy), use inventory.quantityOnHand
      const effectiveSellable = pBatches.length > 0 ? sellableQty : prod.quantityOnHand;
      if (effectiveSellable <= 0 || prod.pricePaise <= 0) continue;

      // 1. Check near-expiry eligibility (earliest non-expired batch within window)
      const nearBatches = pBatches.filter((b) => {
        if (b.quantityAvailable <= 0 || b.status !== 'active' || !b.expiryDate) return false;
        const exp = String(b.expiryDate).slice(0, 10);
        const days = daysUntilExpiryKolkata(exp, today);
        return days >= 0 && days <= store.nearExpiryWindowDays;
      });

      if (nearBatches.length > 0) {
        const earliest = nearBatches[0]!;
        const totalNearQty = nearBatches.reduce((sum, b) => sum + b.quantityAvailable, 0);
        const exp = String(earliest.expiryDate).slice(0, 10);
        const days = daysUntilExpiryKolkata(exp, today);

        const explicitNear =
          activeCampaigns.find(
            (c) => c.promotionType === 'near_expiry' && c.batchId === earliest.id,
          ) ??
          activeCampaigns.find(
            (c) =>
              c.promotionType === 'near_expiry' && c.productId === prod.id && !c.batchId,
          ) ??
          activeCampaigns.find(
            (c) => c.promotionType === 'near_expiry' && !c.productId && !c.batchId,
          );

        if (explicitNear || store.nearExpiryOffersEnabled) {
          nearExpiryByProduct.set(prod.id, {
            batchId: earliest.id,
            batchNumber: earliest.batchNumber,
            expiryDate: exp,
            daysRemaining: days,
            availableQty: totalNearQty,
            promotionId: explicitNear?.id ?? null,
            promotionName: explicitNear?.name ?? 'Near-Expiry Clearance',
            discountType: (explicitNear?.discountType as DiscountType) ?? 'percentage',
            discountValue: explicitNear?.discountValue ?? store.nearExpiryDefaultDiscountPct,
            minCartSubtotalPaise:
              explicitNear?.minCartSubtotalPaise ?? store.nearExpiryMinCartPaise,
            priority: explicitNear?.priority ?? 1,
          });
        }
      }

      // 2. Check slow-moving eligibility (skip auto slow-moving if product is already in near-expiry clearance)
      const unitsSold = salesMap.get(prod.id) ?? 0;
      const explicitSlow =
        activeCampaigns.find(
          (c) => c.promotionType === 'slow_moving' && c.productId === prod.id,
        ) ??
        activeCampaigns.find(
          (c) => c.promotionType === 'slow_moving' && !c.productId,
        );

      const qualifiesAutoSlow =
        !nearExpiryByProduct.has(prod.id) &&
        store.slowMovingOffersEnabled &&
        effectiveSellable >= store.slowMovingMinStock &&
        unitsSold <= store.slowMovingMaxUnitsSold;

      if ((explicitSlow && explicitSlow.productId === prod.id) || qualifiesAutoSlow) {
        slowMovingByProduct.set(prod.id, {
          promotionId: explicitSlow?.id ?? null,
          promotionName: explicitSlow?.name ?? 'Special Price — Slow-Moving Deal',
          discountType: (explicitSlow?.discountType as DiscountType) ?? 'percentage',
          discountValue: explicitSlow?.discountValue ?? store.slowMovingDefaultDiscountPct,
          minCartSubtotalPaise: explicitSlow?.minCartSubtotalPaise ?? 0,
          unitsSoldInWindow: unitsSold,
          availableQty: effectiveSellable,
          priority: explicitSlow?.priority ?? 2,
        });
      }
    }

    return {
      store,
      today,
      prodMap,
      productRows,
      batchRows,
      campaignRows,
      nearExpiryByProduct,
      slowMovingByProduct,
      expiredBatches,
      salesMap,
    };
  }

  /**
   * Authoritative backend cart & offer evaluation.
   * - Never counts near-expiry promo items toward the ₹200 qualifying subtotal (prevents circular unlocking).
   * - Never stacks multiple promotions on the same unit.
   * - Reverts near-expiry items to regular price if qualifying subtotal drops below threshold.
   */
  async evaluateCartPromotions(params: {
    storeId: string;
    items: Array<{ productId: string; quantity: number }>;
    referenceDate?: string;
  }): Promise<CartPromotionsEvaluation> {
    const snap = await this.getStorePromotionSnapshot({
      storeId: params.storeId,
      referenceDate: params.referenceDate,
    });

    const nearExpiryMinCartPaise = snap.store.nearExpiryMinCartPaise;

    // 1. Compute qualifying regular-price subtotal (exclude near-expiry promo items & their discounts)
    let qualifyingSubtotalPaise = 0;
    for (const item of params.items) {
      const prod = snap.prodMap.get(item.productId);
      if (!prod || item.quantity <= 0) continue;
      if (snap.nearExpiryByProduct.has(item.productId)) {
        // Near-expiry promotional items never count toward unlocking the threshold
        continue;
      }
      qualifyingSubtotalPaise += prod.pricePaise * item.quantity;
    }

    const nearExpiryUnlocked = qualifyingSubtotalPaise >= nearExpiryMinCartPaise;
    const amountToUnlockPaise = Math.max(0, nearExpiryMinCartPaise - qualifyingSubtotalPaise);

    // 2. Price each cart line deterministically
    const lines: EvaluatedCartLine[] = [];
    let totalPromoSavingsPaise = 0;

    for (const item of params.items) {
      const prod = snap.prodMap.get(item.productId);
      if (!prod || item.quantity <= 0) continue;

      const origPrice = prod.pricePaise;
      const nearPromo = snap.nearExpiryByProduct.get(item.productId);
      const slowPromo = snap.slowMovingByProduct.get(item.productId);

      // Determine non-stackable winning promo
      let chosenPromo:
        | {
            type: PromotionType;
            id: string | null;
            name: string;
            discountPerUnitPaise: number;
            discountedUnits: number;
          }
        | null = null;

      const nearEligible =
        nearPromo &&
        qualifyingSubtotalPaise >= nearPromo.minCartSubtotalPaise &&
        nearPromo.availableQty > 0;
      const slowEligible =
        slowPromo &&
        qualifyingSubtotalPaise >= slowPromo.minCartSubtotalPaise &&
        slowPromo.availableQty > 0;

      if (nearEligible && slowEligible) {
        const nearCalc = calculatePromotionalUnitPrice({
          originalPricePaise: origPrice,
          discountType: nearPromo.discountType,
          discountValue: nearPromo.discountValue,
        });
        const slowCalc = calculatePromotionalUnitPrice({
          originalPricePaise: origPrice,
          discountType: slowPromo.discountType,
          discountValue: slowPromo.discountValue,
        });
        if (nearCalc.discountPaise >= slowCalc.discountPaise) {
          chosenPromo = {
            type: 'near_expiry',
            id: nearPromo.promotionId,
            name: nearPromo.promotionName,
            discountPerUnitPaise: nearCalc.discountPaise,
            discountedUnits: Math.min(item.quantity, nearPromo.availableQty),
          };
        } else {
          chosenPromo = {
            type: 'slow_moving',
            id: slowPromo.promotionId,
            name: slowPromo.promotionName,
            discountPerUnitPaise: slowCalc.discountPaise,
            discountedUnits: item.quantity,
          };
        }
      } else if (nearEligible) {
        const nearCalc = calculatePromotionalUnitPrice({
          originalPricePaise: origPrice,
          discountType: nearPromo.discountType,
          discountValue: nearPromo.discountValue,
        });
        chosenPromo = {
          type: 'near_expiry',
          id: nearPromo.promotionId,
          name: nearPromo.promotionName,
          discountPerUnitPaise: nearCalc.discountPaise,
          discountedUnits: Math.min(item.quantity, nearPromo.availableQty),
        };
      } else if (slowEligible) {
        const slowCalc = calculatePromotionalUnitPrice({
          originalPricePaise: origPrice,
          discountType: slowPromo.discountType,
          discountValue: slowPromo.discountValue,
        });
        chosenPromo = {
          type: 'slow_moving',
          id: slowPromo.promotionId,
          name: slowPromo.promotionName,
          discountPerUnitPaise: slowCalc.discountPaise,
          discountedUnits: item.quantity,
        };
      }

      const discountedUnits = chosenPromo?.discountedUnits ?? 0;
      const discountPerUnit = chosenPromo?.discountPerUnitPaise ?? 0;
      const totalLineDiscount = discountPerUnit * discountedUnits;
      const effectiveSubtotalPaise = Math.max(0, origPrice * item.quantity - totalLineDiscount);
      const finalUnitPricePaise =
        item.quantity > 0 ? Math.round(effectiveSubtotalPaise / item.quantity) : origPrice;
      const taxPaise = Math.round((effectiveSubtotalPaise * prod.gstRateBps) / 10000);
      const lineTotalPaise = effectiveSubtotalPaise + taxPaise;

      totalPromoSavingsPaise += totalLineDiscount;

      lines.push({
        productId: prod.id,
        quantity: item.quantity,
        originalUnitPricePaise: origPrice,
        promoDiscountPerUnitPaise: discountPerUnit,
        totalPromoDiscountPaise: totalLineDiscount,
        finalUnitPricePaise,
        effectiveSubtotalPaise,
        promotionId: chosenPromo?.id ?? null,
        promotionType: chosenPromo?.type ?? null,
        promotionName: chosenPromo?.name ?? null,
        gstRateBps: prod.gstRateBps,
        taxPaise,
        lineTotalPaise,
        discountedUnits,
      });
    }

    const summary = calculateOrderSummary(
      lines.map((l) => ({
        subtotalPaise: l.effectiveSubtotalPaise,
        taxPaise: l.taxPaise,
        lineTotalPaise: l.lineTotalPaise,
      })),
      0,
    );

    // 3. Build customer discovery offer cards
    const nearExpiryOffers: EvaluatedOfferCard[] = [];
    for (const [productId, near] of snap.nearExpiryByProduct.entries()) {
      const prod = snap.prodMap.get(productId);
      if (!prod) continue;
      const calc = calculatePromotionalUnitPrice({
        originalPricePaise: prod.pricePaise,
        discountType: near.discountType,
        discountValue: near.discountValue,
      });
      if (calc.discountPaise <= 0) continue;
      const locked = qualifyingSubtotalPaise < near.minCartSubtotalPaise;
      nearExpiryOffers.push({
        offerKey: `near_expiry:${near.batchId}`,
        promotionId: near.promotionId,
        promotionType: 'near_expiry',
        productId: prod.id,
        productName: prod.name,
        brand: prod.brand,
        categoryName: prod.categoryName,
        packSize: prod.packSize,
        unit: prod.unit,
        imageUrl: prod.imageUrl,
        imageUrls: prod.imageUrls ?? [],
        batchId: near.batchId,
        batchNumber: near.batchNumber,
        expiryDate: near.expiryDate,
        daysRemaining: near.daysRemaining,
        unitsSoldInWindow: snap.salesMap.get(prod.id) ?? 0,
        availableQty: near.availableQty,
        originalPricePaise: calc.originalPricePaise,
        promoPricePaise: calc.promoPricePaise,
        savingsPaise: calc.discountPaise,
        discountPercent: calc.discountPercent,
        minCartSubtotalPaise: near.minCartSubtotalPaise,
        locked,
        amountToUnlockPaise: Math.max(0, near.minCartSubtotalPaise - qualifyingSubtotalPaise),
      });
    }

    const slowMovingOffers: EvaluatedOfferCard[] = [];
    for (const [productId, slow] of snap.slowMovingByProduct.entries()) {
      // Avoid cluttering slow-moving section with a product already highlighted in near-expiry
      if (snap.nearExpiryByProduct.has(productId)) continue;
      const prod = snap.prodMap.get(productId);
      if (!prod) continue;
      const calc = calculatePromotionalUnitPrice({
        originalPricePaise: prod.pricePaise,
        discountType: slow.discountType,
        discountValue: slow.discountValue,
      });
      if (calc.discountPaise <= 0) continue;
      const locked = qualifyingSubtotalPaise < slow.minCartSubtotalPaise;
      slowMovingOffers.push({
        offerKey: `slow_moving:${prod.id}`,
        promotionId: slow.promotionId,
        promotionType: 'slow_moving',
        productId: prod.id,
        productName: prod.name,
        brand: prod.brand,
        categoryName: prod.categoryName,
        packSize: prod.packSize,
        unit: prod.unit,
        imageUrl: prod.imageUrl,
        imageUrls: prod.imageUrls ?? [],
        batchId: null,
        batchNumber: null,
        expiryDate: null,
        daysRemaining: null,
        unitsSoldInWindow: slow.unitsSoldInWindow,
        availableQty: slow.availableQty,
        originalPricePaise: calc.originalPricePaise,
        promoPricePaise: calc.promoPricePaise,
        savingsPaise: calc.discountPaise,
        discountPercent: calc.discountPercent,
        minCartSubtotalPaise: slow.minCartSubtotalPaise,
        locked,
        amountToUnlockPaise: Math.max(0, slow.minCartSubtotalPaise - qualifyingSubtotalPaise),
      });
    }

    return {
      qualifyingSubtotalPaise,
      nearExpiryMinCartPaise,
      nearExpiryUnlocked,
      amountToUnlockPaise,
      lines,
      subtotalPaise: summary.subtotalPaise,
      taxPaise: summary.taxPaise,
      totalPromoSavingsPaise,
      totalPaise: summary.totalPaise,
      nearExpiryOffers,
      slowMovingOffers,
    };
  }

  async createPromotion(params: {
    storeId: string;
    actorId?: string;
    name: string;
    promotionType: PromotionType;
    productId?: string | null;
    batchId?: string | null;
    discountType: DiscountType;
    discountValue: number;
    minCartSubtotalPaise: number;
    isActive?: boolean;
    startsAt?: string | null;
    endsAt?: string | null;
    priority?: number;
  }) {
    if (params.discountValue <= 0) {
      throw new ValidationError('Discount value must be greater than zero');
    }
    if (params.discountType === 'percentage' && params.discountValue > 90) {
      throw new ValidationError('Percentage discount cannot exceed 90%');
    }
    if (params.startsAt && params.endsAt && new Date(params.endsAt) <= new Date(params.startsAt)) {
      throw new ValidationError('Campaign end date must be after start date');
    }

    if (params.productId) {
      const [prod] = await this.db
        .select({ id: products.id, pricePaise: products.pricePaise, name: products.name })
        .from(products)
        .where(and(eq(products.storeId, params.storeId), eq(products.id, params.productId)))
        .limit(1);
      if (!prod) throw new NotFoundError('Product not found');
      if (params.discountType === 'fixed_price' && params.discountValue >= prod.pricePaise) {
        throw new ValidationError('Promotional price must be lower than regular selling price');
      }
      const [inv] = await this.db
        .select({ quantityOnHand: inventory.quantityOnHand })
        .from(inventory)
        .where(and(eq(inventory.storeId, params.storeId), eq(inventory.productId, prod.id)))
        .limit(1);
      if (!inv || inv.quantityOnHand <= 0) {
        throw new ValidationError('Cannot create promotion on out-of-stock product');
      }
    }

    if (params.batchId) {
      const [batch] = await this.db
        .select()
        .from(inventoryBatches)
        .where(and(eq(inventoryBatches.storeId, params.storeId), eq(inventoryBatches.id, params.batchId)))
        .limit(1);
      if (!batch) throw new NotFoundError('Batch not found');
      if (batch.quantityAvailable <= 0) {
        throw new ValidationError('Cannot create promotion on depleted batch');
      }
      if (batch.expiryDate && daysUntilExpiryKolkata(String(batch.expiryDate).slice(0, 10)) < 0) {
        throw new ValidationError('Cannot create promotion on expired stock');
      }
    }

    // Prevent duplicate active promotion for same product/batch + type
    const existing = await this.db
      .select()
      .from(promotions)
      .where(
        and(
          eq(promotions.storeId, params.storeId),
          eq(promotions.promotionType, params.promotionType),
          eq(promotions.isActive, true),
        ),
      );
    const conflict = existing.find(
      (e) =>
        (e.productId ?? null) === (params.productId ?? null) &&
        (e.batchId ?? null) === (params.batchId ?? null),
    );
    if (conflict) {
      throw new ConflictError('An active promotion already exists for this target');
    }

    const [created] = await this.db
      .insert(promotions)
      .values({
        storeId: params.storeId,
        name: params.name.trim(),
        promotionType: params.promotionType,
        productId: params.productId ?? null,
        batchId: params.batchId ?? null,
        discountType: params.discountType,
        discountValue: params.discountValue,
        minCartSubtotalPaise: params.minCartSubtotalPaise,
        isActive: params.isActive ?? true,
        startsAt: params.startsAt ? new Date(params.startsAt) : null,
        endsAt: params.endsAt ? new Date(params.endsAt) : null,
        priority: params.priority ?? 1,
      })
      .returning();

    await this.db.insert(auditLogs).values({
      storeId: params.storeId,
      actorType: 'owner',
      actorId: params.actorId ?? 'owner',
      action:
        params.promotionType === 'near_expiry'
          ? 'NEAR_EXPIRY_PROMOTION_ACTIVATED'
          : 'SLOW_MOVING_PROMOTION_ACTIVATED',
      entityType: 'promotion',
      entityId: created!.id,
      metadataJson: {
        name: created!.name,
        productId: created!.productId,
        discountType: created!.discountType,
        discountValue: created!.discountValue,
      },
    });

    return created!;
  }

  async updatePromotion(params: {
    storeId: string;
    promotionId: string;
    patch: Partial<{
      name: string;
      discountType: DiscountType;
      discountValue: number;
      minCartSubtotalPaise: number;
      isActive: boolean;
      startsAt: string | null;
      endsAt: string | null;
      priority: number;
    }>;
  }) {
    const [existing] = await this.db
      .select()
      .from(promotions)
      .where(and(eq(promotions.id, params.promotionId), eq(promotions.storeId, params.storeId)))
      .limit(1);
    if (!existing) throw new NotFoundError('Promotion not found');

    const nextType = params.patch.discountType ?? (existing.discountType as DiscountType);
    const nextVal = params.patch.discountValue ?? existing.discountValue;
    if (nextVal <= 0) throw new ValidationError('Discount value must be positive');
    if (nextType === 'percentage' && nextVal > 90) {
      throw new ValidationError('Percentage discount cannot exceed 90%');
    }

    const [updated] = await this.db
      .update(promotions)
      .set({
        ...(params.patch.name !== undefined ? { name: params.patch.name } : {}),
        ...(params.patch.discountType !== undefined ? { discountType: params.patch.discountType } : {}),
        ...(params.patch.discountValue !== undefined ? { discountValue: params.patch.discountValue } : {}),
        ...(params.patch.minCartSubtotalPaise !== undefined
          ? { minCartSubtotalPaise: params.patch.minCartSubtotalPaise }
          : {}),
        ...(params.patch.isActive !== undefined ? { isActive: params.patch.isActive } : {}),
        ...(params.patch.startsAt !== undefined
          ? { startsAt: params.patch.startsAt ? new Date(params.patch.startsAt) : null }
          : {}),
        ...(params.patch.endsAt !== undefined
          ? { endsAt: params.patch.endsAt ? new Date(params.patch.endsAt) : null }
          : {}),
        ...(params.patch.priority !== undefined ? { priority: params.patch.priority } : {}),
        updatedAt: new Date(),
      })
      .where(eq(promotions.id, params.promotionId))
      .returning();

    return updated!;
  }

  async deletePromotion(params: { storeId: string; promotionId: string }) {
    const [deleted] = await this.db
      .delete(promotions)
      .where(and(eq(promotions.id, params.promotionId), eq(promotions.storeId, params.storeId)))
      .returning();
    if (!deleted) throw new NotFoundError('Promotion not found');
    return deleted;
  }

  async getPromotionAnalytics(params: { storeId: string }) {
    const [promoAgg] = await this.db
      .select({
        totalPromoRevenuePaise: sql<number>`COALESCE(SUM(CASE WHEN ${orderItems.promoDiscountPaise} > 0 THEN ${orderItems.lineTotalPaise} ELSE 0 END), 0)::int`,
        totalCustomerSavingsPaise: sql<number>`COALESCE(SUM(${orderItems.promoDiscountPaise}), 0)::int`,
        nearExpiryUnitsSold: sql<number>`COALESCE(SUM(CASE WHEN ${orderItems.promotionType} = 'near_expiry' THEN ${orderItems.quantity} ELSE 0 END), 0)::int`,
        slowMovingUnitsSold: sql<number>`COALESCE(SUM(CASE WHEN ${orderItems.promotionType} = 'slow_moving' THEN ${orderItems.quantity} ELSE 0 END), 0)::int`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(
        and(
          eq(orders.storeId, params.storeId),
          inArray(orders.status, ['confirmed', 'fulfilled', 'CONFIRMED', 'COMPLETED']),
        ),
      );

    return {
      totalPromoRevenuePaise: promoAgg?.totalPromoRevenuePaise ?? 0,
      totalCustomerSavingsPaise: promoAgg?.totalCustomerSavingsPaise ?? 0,
      nearExpiryUnitsSold: promoAgg?.nearExpiryUnitsSold ?? 0,
      slowMovingUnitsSold: promoAgg?.slowMovingUnitsSold ?? 0,
    };
  }
}
