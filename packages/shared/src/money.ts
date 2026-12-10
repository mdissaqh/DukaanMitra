export interface LineCalculationInput {
  unitPricePaise: number;
  quantity: number;
  /** GST rate in basis points (e.g. 500 = 5.00%, 1800 = 18.00%). Store-configured, never invented. */
  gstRateBps: number;
}

export interface LineCalculationResult {
  subtotalPaise: number;
  taxPaise: number;
  lineTotalPaise: number;
}

/**
 * Deterministic integer-paise line calculation.
 * Rounds tax half-up to nearest paise to avoid floating-point drift.
 */
export function calculateLineTotals(input: LineCalculationInput): LineCalculationResult {
  if (!Number.isInteger(input.unitPricePaise) || input.unitPricePaise < 0) {
    throw new Error('unitPricePaise must be a non-negative integer');
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error('quantity must be positive');
  }
  if (!Number.isInteger(input.gstRateBps) || input.gstRateBps < 0 || input.gstRateBps > 10000) {
    throw new Error('gstRateBps must be an integer between 0 and 10000');
  }

  const subtotalPaise = Math.round(input.unitPricePaise * input.quantity);
  const taxPaise = Math.round((subtotalPaise * input.gstRateBps) / 10000);
  const lineTotalPaise = subtotalPaise + taxPaise;

  return { subtotalPaise, taxPaise, lineTotalPaise };
}

export interface OrderSummaryResult {
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
}

/**
 * Aggregates line calculations and applies store-configured discount safely.
 */
export function calculateOrderSummary(
  lines: LineCalculationResult[],
  discountPaise = 0,
): OrderSummaryResult {
  if (!Number.isInteger(discountPaise) || discountPaise < 0) {
    throw new Error('discountPaise must be a non-negative integer');
  }

  let subtotalPaise = 0;
  let taxPaise = 0;

  for (const line of lines) {
    subtotalPaise += line.subtotalPaise;
    taxPaise += line.taxPaise;
  }

  const grossPaise = subtotalPaise + taxPaise;
  const appliedDiscount = Math.min(discountPaise, grossPaise);
  const totalPaise = grossPaise - appliedDiscount;

  return {
    subtotalPaise,
    taxPaise,
    discountPaise: appliedDiscount,
    totalPaise,
  };
}

/**
 * Formats integer paise as Indian Rupees (e.g. 12550 -> "₹125.50").
 */
export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}
