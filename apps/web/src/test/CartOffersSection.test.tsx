import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  CartOffersSection,
  type CartPromotionsSummary,
} from '@/components/assistant/CartOffersSection';

describe('CartOffersSection', () => {
  const baseNearOffer = {
    offerKey: 'near_expiry:b1',
    promotionId: null,
    promotionType: 'near_expiry' as const,
    productId: 'p-near',
    productName: 'Parle Hide & Seek Biscuit',
    brand: 'Parle',
    categoryName: 'Biscuits',
    packSize: '100g',
    unit: 'packet',
    imageUrl: null,
    imageUrls: [],
    batchId: 'b1',
    batchNumber: 'BATCH-A',
    expiryDate: '2026-12-20',
    daysRemaining: 10,
    unitsSoldInWindow: 0,
    availableQty: 12,
    originalPricePaise: 3000,
    promoPricePaise: 2400,
    savingsPaise: 600,
    discountPercent: 20,
    minCartSubtotalPaise: 20000,
    locked: true,
    amountToUnlockPaise: 5000,
  };

  const baseSlowOffer = {
    offerKey: 'slow_moving:p-slow',
    promotionId: null,
    promotionType: 'slow_moving' as const,
    productId: 'p-slow',
    productName: 'Bingo Mad Angles',
    brand: 'Bingo',
    categoryName: 'Snacks',
    packSize: '66g',
    unit: 'packet',
    imageUrl: null,
    imageUrls: [],
    batchId: null,
    batchNumber: null,
    expiryDate: null,
    daysRemaining: null,
    unitsSoldInWindow: 1,
    availableQty: 45,
    originalPricePaise: 2000,
    promoPricePaise: 1500,
    savingsPaise: 500,
    discountPercent: 25,
    minCartSubtotalPaise: 0,
    locked: false,
    amountToUnlockPaise: 0,
  };

  it('shows locked near-expiry banner with remaining amount and allows slow-moving add', () => {
    const onAdd = vi.fn();
    const summary: CartPromotionsSummary = {
      qualifyingSubtotalPaise: 15000,
      nearExpiryMinCartPaise: 20000,
      nearExpiryUnlocked: false,
      amountToUnlockPaise: 5000,
      nearExpiryOffers: [baseNearOffer],
      slowMovingOffers: [baseSlowOffer],
    };

    render(<CartOffersSection promotions={summary} onAddOfferProduct={onAdd} />);

    expect(screen.getByTestId('near-expiry-banner')).toHaveTextContent('Unlock Special Offers');
    expect(screen.getByTestId('near-expiry-banner')).toHaveTextContent('Add ₹50 more');
    expect(screen.getByRole('button', { name: /Locked/i })).toBeDisabled();

    const addSlowBtn = screen.getByRole('button', { name: /Add to Cart/i });
    expect(addSlowBtn).toBeEnabled();
    fireEvent.click(addSlowBtn);
    expect(onAdd).toHaveBeenCalledWith('p-slow');
  });

  it('unlocks near-expiry offer when subtotal reaches ₹200 and calls onAddOfferProduct', () => {
    const onAdd = vi.fn();
    const summary: CartPromotionsSummary = {
      qualifyingSubtotalPaise: 20000,
      nearExpiryMinCartPaise: 20000,
      nearExpiryUnlocked: true,
      amountToUnlockPaise: 0,
      nearExpiryOffers: [{ ...baseNearOffer, locked: false, amountToUnlockPaise: 0 }],
      slowMovingOffers: [],
    };

    render(<CartOffersSection promotions={summary} onAddOfferProduct={onAdd} />);

    expect(screen.getByTestId('near-expiry-banner')).toHaveTextContent(
      'Your special offers are unlocked!',
    );
    const addNearBtn = screen.getByRole('button', { name: /Add at ₹24/i });
    expect(addNearBtn).toBeEnabled();
    fireEvent.click(addNearBtn);
    expect(onAdd).toHaveBeenCalledWith('p-near');
  });
});
