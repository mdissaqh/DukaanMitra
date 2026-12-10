import { z } from 'zod';

export const STORE_TIMEZONE = 'Asia/Kolkata';

export const PROMOTION_TYPES = ['near_expiry', 'slow_moving'] as const;
export type PromotionType = (typeof PROMOTION_TYPES)[number];
export const promotionTypeSchema = z.enum(PROMOTION_TYPES);

export const DISCOUNT_TYPES = ['percentage', 'fixed_price'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];
export const discountTypeSchema = z.enum(DISCOUNT_TYPES);

export const createBatchSchema = z.object({
  batchNumber: z.string().max(60).optional(),
  quantity: z.number().int().positive(),
  receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional(),
  costPricePaise: z.number().int().min(0).optional(),
});

export const createPromotionSchema = z.object({
  name: z.string().min(2).max(120),
  promotionType: promotionTypeSchema,
  productId: z.string().uuid().nullable().optional(),
  batchId: z.string().uuid().nullable().optional(),
  discountType: discountTypeSchema.default('percentage'),
  discountValue: z.number().int().positive(),
  minCartSubtotalPaise: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  priority: z.number().int().min(1).max(100).default(1),
});

export const updatePromotionSchema = createPromotionSchema.partial();

/**
 * Returns YYYY-MM-DD in Asia/Kolkata timezone.
 */
export function getKolkataTodayDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: STORE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/**
 * Adds calendar days to a YYYY-MM-DD date string in UTC-safe date arithmetic.
 */
export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = Date.UTC(y!, m! - 1, d! + days);
  return new Date(utc).toISOString().slice(0, 10);
}

/**
 * Computes signed calendar day difference: expiryDate - referenceDate.
 * 0 = expires today; < 0 = already expired; > 0 = days remaining.
 */
export function daysUntilExpiryKolkata(
  expiryDate: string,
  referenceDate: string = getKolkataTodayDateString(),
): number {
  const [ey, em, ed] = expiryDate.slice(0, 10).split('-').map(Number);
  const [ry, rm, rd] = referenceDate.slice(0, 10).split('-').map(Number);
  const expUtc = Date.UTC(ey!, em! - 1, ed!);
  const refUtc = Date.UTC(ry!, rm! - 1, rd!);
  return Math.round((expUtc - refUtc) / 86_400_000);
}

export interface PromoPriceCalculation {
  originalPricePaise: number;
  promoPricePaise: number;
  discountPaise: number;
  discountPercent: number;
}

/**
 * Deterministic unit promotional price calculation in integer paise.
 */
export function calculatePromotionalUnitPrice(params: {
  originalPricePaise: number;
  discountType: DiscountType;
  discountValue: number;
}): PromoPriceCalculation {
  const orig = Math.max(0, Math.round(params.originalPricePaise));
  if (orig === 0) {
    return { originalPricePaise: 0, promoPricePaise: 0, discountPaise: 0, discountPercent: 0 };
  }

  let promoPricePaise = orig;
  if (params.discountType === 'percentage') {
    const pct = Math.min(90, Math.max(1, params.discountValue));
    const rawDiscount = Math.round((orig * pct) / 100);
    promoPricePaise = Math.max(0, orig - rawDiscount);
  } else {
    promoPricePaise = Math.min(orig, Math.max(0, Math.round(params.discountValue)));
  }

  const discountPaise = Math.max(0, orig - promoPricePaise);
  const discountPercent = orig > 0 ? Math.round((discountPaise * 100) / orig) : 0;

  return {
    originalPricePaise: orig,
    promoPricePaise,
    discountPaise,
    discountPercent,
  };
}
