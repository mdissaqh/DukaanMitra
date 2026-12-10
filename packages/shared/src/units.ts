import { z } from 'zod';

export const PRODUCT_UNITS = [
  'piece',
  'packet',
  'gram',
  'kilogram',
  'millilitre',
  'litre',
] as const;

export type ProductUnit = (typeof PRODUCT_UNITS)[number];

export const productUnitSchema = z.enum(PRODUCT_UNITS);

type UnitFamily = 'count' | 'weight' | 'volume';

const UNIT_FAMILY: Record<ProductUnit, UnitFamily> = {
  piece: 'count',
  packet: 'count',
  gram: 'weight',
  kilogram: 'weight',
  millilitre: 'volume',
  litre: 'volume',
};

/**
 * Conversion factor to the base unit of each family:
 * - count: 1 (piece/packet are discrete, not cross-convertible unless same unit)
 * - weight: gram (1 kg = 1000 g)
 * - volume: millilitre (1 L = 1000 ml)
 */
const TO_BASE_FACTOR: Record<ProductUnit, number> = {
  piece: 1,
  packet: 1,
  gram: 1,
  kilogram: 1000,
  millilitre: 1,
  litre: 1000,
};

export function areUnitsCompatible(from: ProductUnit, to: ProductUnit): boolean {
  if (from === to) return true;
  const familyA = UNIT_FAMILY[from];
  const familyB = UNIT_FAMILY[to];
  if (familyA !== familyB) return false;
  // piece and packet are both discrete count units, not freely interchangeable
  if (familyA === 'count') return false;
  return true;
}

/**
 * Converts a quantity between compatible units (e.g. kilogram <-> gram, litre <-> millilitre).
 * Throws an explicit error for incompatible units (e.g. kilogram -> litre, piece -> packet).
 */
export function convertUnitQuantity(
  quantity: number,
  from: ProductUnit,
  to: ProductUnit,
): number {
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error(`Invalid quantity: ${quantity}`);
  }
  if (!areUnitsCompatible(from, to)) {
    throw new Error(`Incompatible units: cannot convert "${from}" to "${to}"`);
  }
  if (from === to) return quantity;

  const baseQty = quantity * TO_BASE_FACTOR[from];
  return baseQty / TO_BASE_FACTOR[to];
}

export function formatUnitLabel(unit: ProductUnit, qty?: number): string {
  const shortLabels: Record<ProductUnit, string> = {
    piece: qty === 1 ? 'pc' : 'pcs',
    packet: qty === 1 ? 'pkt' : 'pkts',
    gram: 'g',
    kilogram: 'kg',
    millilitre: 'ml',
    litre: 'L',
  };
  return shortLabels[unit];
}
