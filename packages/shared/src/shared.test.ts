import { describe, expect, it } from 'vitest';
import {
  areUnitsCompatible,
  convertUnitQuantity,
  calculateLineTotals,
  calculateOrderSummary,
  formatInr,
  formatReorderToastMessage,
  SOCKET_EVENTS,
} from './index.js';

describe('units', () => {
  it('converts compatible weight and volume units', () => {
    expect(areUnitsCompatible('kilogram', 'gram')).toBe(true);
    expect(convertUnitQuantity(2.5, 'kilogram', 'gram')).toBe(2500);
    expect(convertUnitQuantity(500, 'millilitre', 'litre')).toBe(0.5);
  });

  it('rejects incompatible units', () => {
    expect(areUnitsCompatible('kilogram', 'litre')).toBe(false);
    expect(() => convertUnitQuantity(1, 'kilogram', 'litre')).toThrow(/Incompatible units/);
    expect(() => convertUnitQuantity(1, 'piece', 'packet')).toThrow(/Incompatible units/);
  });
});

describe('money & deterministic billing', () => {
  it('calculates integer paise line totals and summary accurately', () => {
    const maggi = calculateLineTotals({ unitPricePaise: 1400, quantity: 2, gstRateBps: 1200 });
    expect(maggi).toEqual({ subtotalPaise: 2800, taxPaise: 336, lineTotalPaise: 3136 });

    const milk = calculateLineTotals({ unitPricePaise: 2700, quantity: 1, gstRateBps: 0 });
    expect(milk).toEqual({ subtotalPaise: 2700, taxPaise: 0, lineTotalPaise: 2700 });

    const summary = calculateOrderSummary([maggi, milk], 100);
    expect(summary).toEqual({
      subtotalPaise: 5500,
      taxPaise: 336,
      discountPaise: 100,
      totalPaise: 5736,
    });
    expect(formatInr(summary.totalPaise)).toBe('₹57.36');
  });
});

describe('formatReorderToastMessage', () => {
  it('formats creation, partial approval, full approval, and safe fallbacks without undefined/null/NaN', () => {
    const created = formatReorderToastMessage({
      eventType: SOCKET_EVENTS.REORDER_CREATED,
      poNumber: 'PO-1001',
      productName: 'Maggi Noodles',
      requestedQuantity: 30,
      unit: 'packets',
      supplierName: 'National FMCG Distributors',
    });
    expect(created).toBe('Auto-Reorder PO-1001: 30 packets × Maggi Noodles → National FMCG Distributors');

    const partial = formatReorderToastMessage({
      eventType: SOCKET_EVENTS.REORDER_COMPLETED,
      workflowStatus: 'COMPLETED',
      approvalStatus: 'PARTIALLY_APPROVED',
      poNumber: 'PO-1001',
      productName: 'Maggi Noodles',
      requestedQuantity: 30,
      approvedQuantity: 24,
      unit: 'packets',
      supplierName: 'National FMCG Distributors',
      approvalReason: 'Limited warehouse availability.',
    });
    expect(partial).toBe(
      'PO-1001: Supplier approved 24 of 30 packets (Maggi Noodles). Reason: Limited warehouse availability.',
    );

    const full = formatReorderToastMessage({
      eventType: SOCKET_EVENTS.REORDER_COMPLETED,
      workflowStatus: 'COMPLETED',
      approvalStatus: 'APPROVED',
      poNumber: 'PO-1002',
      productName: 'Amul Taaza Milk',
      requestedQuantity: 20,
      approvedQuantity: 20,
      unit: 'litres',
      supplierName: 'Gupta Dairy & Fresh',
    });
    expect(full).toBe('PO-1002: Supplier approved the complete order of 20 litres (Amul Taaza Milk).');

    const fallback = formatReorderToastMessage({
      eventType: SOCKET_EVENTS.REORDER_CREATED,
      poNumber: 'PO-1003',
      productName: 'Tata Salt',
      requestedQuantity: Number.NaN,
      supplierName: undefined,
    });
    expect(fallback).toBe('Auto-Reorder PO-1003: Tata Salt → Supplier information unavailable');
    expect(fallback).not.toContain('undefined');
    expect(fallback).not.toContain('NaN');
    expect(fallback).not.toContain('null');
  });
});
