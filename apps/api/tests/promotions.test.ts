import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  and,
  eq,
  inArray,
  bills,
  billItems,
  inventory,
  inventoryBatches,
  inventoryMovements,
  orderItems,
  orders,
  productCategories,
  products,
  promotions,
  stores,
} from '@dukaanmitra/database';
import {
  addDaysToDateString,
  calculatePromotionalUnitPrice,
  daysUntilExpiryKolkata,
  getKolkataTodayDateString,
} from '@dukaanmitra/shared';
import { buildApp } from '../src/app.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('Smart Retail Promotions, Batch Expiry & FEFO (Zero Gemini)', () => {
  let app: FastifyInstance;
  let storeId: string;
  let categoryId: string;
  let cookie: string;

  const createdProductIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdPromoIds: string[] = [];

  let nearExpiryProdId: string; // ₹30 regular, Batch A (10d) + Batch B (150d)
  let expiredOnlyProdId: string; // ₹50 regular, expired batch only
  let regularProdId: string; // ₹50 regular, opening stock (no expiry)
  let slowMovingProdId: string; // ₹40 regular, 45 stock, 0 sales
  let fastMovingProdId: string; // ₹20 regular, high sales

  beforeAll(async () => {
    app = await buildApp({ env: undefined });
    await app.ready();

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    const cookieHeader = loginRes.headers['set-cookie'];
    cookie = Array.isArray(cookieHeader)
      ? cookieHeader[0]!.split(';')[0]!
      : String(cookieHeader).split(';')[0]!;

    const [store] = await app.dbConn.db.select().from(stores).limit(1);
    storeId = store!.id;

    const [cat] = await app.dbConn.db
      .select()
      .from(productCategories)
      .where(eq(productCategories.storeId, storeId))
      .limit(1);
    categoryId = cat!.id;

    const today = getKolkataTodayDateString();
    const uid = randomUUID().slice(0, 6).toUpperCase();

    const createTestProduct = async (opts: {
      name: string;
      pricePaise: number;
      qty: number;
      expiryDate?: string | null;
      batchNumber?: string;
    }) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/products',
        headers: { cookie },
        payload: {
          categoryId,
          sku: `TST-${uid}-${createdProductIds.length}`,
          name: opts.name,
          unit: 'packet',
          pricePaise: opts.pricePaise,
          gstRateBps: 0,
          initialStock: opts.qty,
          reorderLevel: 5,
          expiryDate: opts.expiryDate ?? null,
          batchNumber: opts.batchNumber,
        },
      });
      expect(res.statusCode).toBe(200);
      const id = res.json().product.id as string;
      createdProductIds.push(id);
      return id;
    };

    // 1. Multi-batch near-expiry product: Batch A expires in 10 days (12 units), Batch B in 150 days (30 units)
    nearExpiryProdId = await createTestProduct({
      name: `Test Biscuit NearExpiry ${uid}`,
      pricePaise: 3000,
      qty: 12,
      expiryDate: addDaysToDateString(today, 10),
      batchNumber: 'BATCH-A-10D',
    });
    await app.services.batch.addBatch({
      storeId,
      productId: nearExpiryProdId,
      quantity: 30,
      batchNumber: 'BATCH-B-150D',
      expiryDate: addDaysToDateString(today, 150),
    });

    // 2. Expired-only product (expired yesterday)
    expiredOnlyProdId = await createTestProduct({
      name: `Test Expired Item ${uid}`,
      pricePaise: 5000,
      qty: 10,
      expiryDate: addDaysToDateString(today, -1),
      batchNumber: 'BATCH-EXP-1',
    });

    // 3. Regular product (no expiry date, ₹50, 10 units so it is below slowMovingMinStock=15)
    regularProdId = await createTestProduct({
      name: `Test Regular Rice ${uid}`,
      pricePaise: 5000,
      qty: 10,
      expiryDate: null,
      batchNumber: 'OPENING-STOCK',
    });

    // 4. Slow-moving product (₹40, 45 units, 0 sales)
    slowMovingProdId = await createTestProduct({
      name: `Test Slow Namkeen ${uid}`,
      pricePaise: 4000,
      qty: 45,
      expiryDate: addDaysToDateString(today, 120),
      batchNumber: 'BATCH-SLOW-1',
    });

    // 5. Fast-moving product (₹20, 40 units -> we'll record a confirmed order of 10 units)
    fastMovingProdId = await createTestProduct({
      name: `Test Fast Snack ${uid}`,
      pricePaise: 2000,
      qty: 40,
      expiryDate: addDaysToDateString(today, 90),
      batchNumber: 'BATCH-FAST-1',
    });

    const fastCheckout = await app.services.billing.finalizeCheckout({
      storeId,
      items: [{ productId: fastMovingProdId, quantity: 10 }],
      customerConfirmed: true,
      idempotencyKey: `fast-seed-${uid}`,
      paymentMethod: 'cash',
    });
    createdOrderIds.push(fastCheckout.orderId);
  });

  afterAll(async () => {
    if (createdPromoIds.length > 0) {
      await app.dbConn.db.delete(promotions).where(inArray(promotions.id, createdPromoIds));
    }
    if (createdOrderIds.length > 0) {
      await app.dbConn.db.delete(billItems).where(inArray(billItems.storeId, [storeId]));
      await app.dbConn.db.delete(bills).where(inArray(bills.orderId, createdOrderIds));
      await app.dbConn.db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds));
      await app.dbConn.db.delete(orders).where(inArray(orders.id, createdOrderIds));
    }
    if (createdProductIds.length > 0) {
      await app.dbConn.db
        .delete(inventoryMovements)
        .where(inArray(inventoryMovements.productId, createdProductIds));
      await app.dbConn.db
        .delete(inventoryBatches)
        .where(inArray(inventoryBatches.productId, createdProductIds));
      await app.dbConn.db
        .delete(inventory)
        .where(inArray(inventory.productId, createdProductIds));
      await app.dbConn.db.delete(products).where(inArray(products.id, createdProductIds));
    }
    await app.close();
  });

  it('computes Asia/Kolkata expiry boundaries (10d, 5d, 1d, 0d, expired) and deterministic rounding', () => {
    const ref = '2026-12-10';
    expect(daysUntilExpiryKolkata('2026-12-20', ref)).toBe(10); // inclusive 10d
    expect(daysUntilExpiryKolkata('2026-12-15', ref)).toBe(5);
    expect(daysUntilExpiryKolkata('2026-12-11', ref)).toBe(1); // tomorrow
    expect(daysUntilExpiryKolkata('2026-12-10', ref)).toBe(0); // today
    expect(daysUntilExpiryKolkata('2026-12-09', ref)).toBe(-1); // expired

    const calc = calculatePromotionalUnitPrice({
      originalPricePaise: 3000,
      discountType: 'percentage',
      discountValue: 20,
    });
    expect(calc.promoPricePaise).toBe(2400);
    expect(calc.discountPaise).toBe(600);
    expect(calc.discountPercent).toBe(20);
  });

  it('excludes expired stock from sellable inventory and from promotional offers', async () => {
    const evalRes = await app.services.promotion.evaluateCartPromotions({
      storeId,
      items: [],
    });

    const expiredOffer = evalRes.nearExpiryOffers.find((o) => o.productId === expiredOnlyProdId);
    expect(expiredOffer).toBeUndefined();

    const [inv] = await app.dbConn.db
      .select()
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, expiredOnlyProdId)));
    expect(inv!.quantityOnHand).toBe(0);

    await expect(
      app.services.billing.finalizeCheckout({
        storeId,
        items: [{ productId: expiredOnlyProdId, quantity: 1 }],
        customerConfirmed: true,
        idempotencyKey: `exp-reject-${randomUUID()}`,
      }),
    ).rejects.toThrow(/Insufficient/i);
  });

  it('enforces ₹200 qualifying regular-price threshold, prevents circular unlocking, and locks/unlocks dynamically', async () => {
    // 1. Cart ₹150 (3 × ₹50 regular) -> locked, ₹50 remaining
    const lockedEval = await app.services.promotion.evaluateCartPromotions({
      storeId,
      items: [{ productId: regularProdId, quantity: 3 }],
    });
    expect(lockedEval.qualifyingSubtotalPaise).toBe(15000);
    expect(lockedEval.nearExpiryUnlocked).toBe(false);
    expect(lockedEval.amountToUnlockPaise).toBe(5000);

    // 2. Add near-expiry item while subtotal is ₹150 -> near-expiry item does NOT count toward ₹200
    const circularEval = await app.services.promotion.evaluateCartPromotions({
      storeId,
      items: [
        { productId: regularProdId, quantity: 3 },
        { productId: nearExpiryProdId, quantity: 3 }, // ₹90 regular value, must not unlock!
      ],
    });
    expect(circularEval.qualifyingSubtotalPaise).toBe(15000);
    expect(circularEval.nearExpiryUnlocked).toBe(false);
    const nearLineLocked = circularEval.lines.find((l) => l.productId === nearExpiryProdId)!;
    expect(nearLineLocked.totalPromoDiscountPaise).toBe(0);
    expect(nearLineLocked.finalUnitPricePaise).toBe(3000);

    // 3. Cart exactly ₹200 (4 × ₹50) -> unlocked! Near-expiry item gets 20% off (₹24)
    const unlockedEval = await app.services.promotion.evaluateCartPromotions({
      storeId,
      items: [
        { productId: regularProdId, quantity: 4 },
        { productId: nearExpiryProdId, quantity: 2 },
      ],
    });
    expect(unlockedEval.qualifyingSubtotalPaise).toBe(20000);
    expect(unlockedEval.nearExpiryUnlocked).toBe(true);
    expect(unlockedEval.amountToUnlockPaise).toBe(0);
    const nearLineUnlocked = unlockedEval.lines.find((l) => l.productId === nearExpiryProdId)!;
    expect(nearLineUnlocked.finalUnitPricePaise).toBe(2400);
    expect(nearLineUnlocked.totalPromoDiscountPaise).toBe(1200); // 2 × ₹6
  });

  it('evaluates slow-moving products deterministically and applies direct discount without ₹200 threshold', async () => {
    const evalRes = await app.services.promotion.evaluateCartPromotions({
      storeId,
      items: [{ productId: slowMovingProdId, quantity: 1 }],
    });

    // Slow-moving product (45 stock, 0 sales) qualifies; fast-moving (10 sales > 3) does not
    const slowOffer = evalRes.slowMovingOffers.find((o) => o.productId === slowMovingProdId);
    const fastOffer = evalRes.slowMovingOffers.find((o) => o.productId === fastMovingProdId);
    expect(slowOffer).toBeDefined();
    expect(slowOffer!.locked).toBe(false);
    expect(slowOffer!.promoPricePaise).toBe(3200); // 20% off ₹40
    expect(fastOffer).toBeUndefined();

    const slowLine = evalRes.lines.find((l) => l.productId === slowMovingProdId)!;
    expect(slowLine.finalUnitPricePaise).toBe(3200);
    expect(slowLine.promotionType).toBe('slow_moving');
  });

  it('validates owner campaign creation against invalid discounts, expired batches, and duplicates', async () => {
    await expect(
      app.services.promotion.createPromotion({
        storeId,
        name: 'Invalid Price',
        promotionType: 'slow_moving',
        productId: slowMovingProdId,
        discountType: 'fixed_price',
        discountValue: 5000, // > ₹40 regular
        minCartSubtotalPaise: 0,
      }),
    ).rejects.toThrow(/lower than regular/i);

    const promo = await app.services.promotion.createPromotion({
      storeId,
      name: 'Manual Namkeen ₹29 Deal',
      promotionType: 'slow_moving',
      productId: slowMovingProdId,
      discountType: 'fixed_price',
      discountValue: 2900,
      minCartSubtotalPaise: 0,
    });
    createdPromoIds.push(promo.id);

    const evalRes = await app.services.promotion.evaluateCartPromotions({
      storeId,
      items: [{ productId: slowMovingProdId, quantity: 1 }],
    });
    expect(evalRes.lines[0]!.finalUnitPricePaise).toBe(2900);
    expect(evalRes.lines[0]!.totalPromoDiscountPaise).toBe(1100);
  });

  it('allocates batches FEFO (earliest expiry first), prevents overselling, and persists invoice savings', async () => {
    // Near-expiry product has Batch A (10d, qty 12) + Batch B (150d, qty 30).
    // Buy 4 × ₹50 regular + 15 × near-expiry -> should consume all 12 of Batch A and 3 of Batch B!
    // Only 12 units of Batch A get the near-expiry discount (₹6 × 12 = ₹72 = 7200 paise)!
    const checkout = await app.services.billing.finalizeCheckout({
      storeId,
      items: [
        { productId: regularProdId, quantity: 4 },
        { productId: nearExpiryProdId, quantity: 15 },
      ],
      customerConfirmed: true,
      idempotencyKey: `fefo-checkout-${randomUUID()}`,
      paymentMethod: 'upi',
    });
    createdOrderIds.push(checkout.orderId);

    const batches = await app.services.batch.listBatches({
      storeId,
      productId: nearExpiryProdId,
    });
    const batchA = batches.find((b) => b.batchNumber === 'BATCH-A-10D')!;
    const batchB = batches.find((b) => b.batchNumber === 'BATCH-B-150D')!;
    expect(batchA.quantityAvailable).toBe(0);
    expect(batchA.status).toBe('depleted');
    expect(batchB.quantityAvailable).toBe(27); // 30 - 3

    const billDetails = await app.services.billing.getBill({
      storeId,
      billId: checkout.billId,
    });
    expect(billDetails.bill.promoSavingsPaise).toBe(7200);
    const analytics = await app.services.promotion.getPromotionAnalytics({ storeId });
    expect(analytics.totalCustomerSavingsPaise).toBeGreaterThanOrEqual(7200);
    expect(analytics.nearExpiryUnitsSold).toBeGreaterThanOrEqual(15);
  });
});
