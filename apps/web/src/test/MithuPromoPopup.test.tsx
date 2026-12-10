import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MithuPromoPopup } from '@/components/assistant/MithuPromoPopup';
import {
  MITHU_FLIRTY_MESSAGES,
  selectMithuPromoProduct,
  type PromoCandidateProduct,
} from '@/components/assistant/mithuPromoEngine';

const CATALOGUE: PromoCandidateProduct[] = [
  {
    id: 'prod-maggi',
    name: 'Maggi 2-Minute Masala Noodles',
    brand: 'Nestle',
    categoryName: 'Noodles & Instant Food',
    packSize: '70g',
    unit: 'packet',
    pricePaise: 1400,
    quantityOnHand: 25,
    imageUrl: 'https://example.com/maggi.jpg',
  },
  {
    id: 'prod-lays',
    name: 'Lays Classic Salted Potato Chips',
    brand: 'Lays',
    categoryName: 'Snacks',
    packSize: '50g',
    unit: 'packet',
    pricePaise: 2000,
    quantityOnHand: 18,
    imageUrl: 'https://example.com/lays.jpg',
  },
  {
    id: 'prod-hide-seek',
    name: 'Parle Hide & Seek Chocolate Chip Biscuit',
    brand: 'Parle',
    categoryName: 'Biscuits & Snacks',
    packSize: '100g',
    unit: 'packet',
    pricePaise: 3000,
    quantityOnHand: 0, // Out of stock -> must never be recommended
    imageUrl: 'https://example.com/hidenseek.jpg',
  },
  {
    id: 'prod-milk',
    name: 'Amul Taaza Toned Milk',
    brand: 'Amul',
    categoryName: 'Dairy',
    packSize: '500ml',
    unit: 'packet',
    pricePaise: 2700,
    quantityOnHand: 15,
    imageUrl: 'https://example.com/milk.jpg',
  },
];

describe('selectMithuPromoProduct', () => {
  it('recommends a complementary in-stock product and skips out-of-stock or in-cart items', () => {
    const promo = selectMithuPromoProduct({
      catalogue: CATALOGUE,
      cartItems: [{ productId: 'prod-maggi', productName: 'Maggi 2-Minute Masala Noodles', quantity: 2 }],
      customerHistory: [],
      excludedProductIds: new Set(),
    });

    expect(promo).not.toBeNull();
    expect(promo!.product.id).toBe('prod-lays');
    expect(promo!.product.quantityOnHand).toBeGreaterThan(0);
    expect(MITHU_FLIRTY_MESSAGES).toContain(promo!.message);
  });

  it('never recommends excluded products or repeats the previous message index', () => {
    const excluded = new Set(['prod-lays', 'prod-maggi']);
    const promo = selectMithuPromoProduct({
      catalogue: CATALOGUE,
      cartItems: [],
      customerHistory: [{ productId: 'prod-milk', productName: 'Amul Taaza Toned Milk', purchaseCount: 3 }],
      excludedProductIds: excluded,
      lastMessageIndex: 9,
    });

    expect(promo).not.toBeNull();
    expect(promo!.product.id).toBe('prod-milk');
    expect(promo!.messageIndex).not.toBe(9);
  });

  it('returns null when all in-stock products are in cart or excluded', () => {
    const promo = selectMithuPromoProduct({
      catalogue: CATALOGUE,
      cartItems: [
        { productId: 'prod-maggi', productName: 'Maggi 2-Minute Masala Noodles', quantity: 1 },
        { productId: 'prod-lays', productName: 'Lays Classic Salted Potato Chips', quantity: 1 },
      ],
      customerHistory: [],
      excludedProductIds: new Set(['prod-milk']),
    });
    expect(promo).toBeNull();
  });
});

describe('MithuPromoPopup component', () => {
  it('renders product details, English witty message, Change Suggestion, Add to Cart, and Dismiss actions', () => {
    const onAddToCart = vi.fn();
    const onChangeSuggestion = vi.fn();
    const onDismiss = vi.fn();

    const promo = selectMithuPromoProduct({
      catalogue: CATALOGUE,
      cartItems: [{ productId: 'prod-maggi', productName: 'Maggi 2-Minute Masala Noodles', quantity: 1 }],
      customerHistory: [],
      excludedProductIds: new Set(),
    })!;

    render(
      <MithuPromoPopup
        promo={promo}
        onAddToCart={onAddToCart}
        onChangeSuggestion={onChangeSuggestion}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByTestId('mithu-promo-popup')).toBeInTheDocument();
    expect(screen.getByText(/Lays Classic Salted Potato Chips/i)).toBeInTheDocument();
    expect(screen.getByText('₹20')).toBeInTheDocument();
    expect(screen.getByText(promo.message)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Change Suggestion/i }));
    expect(onChangeSuggestion).toHaveBeenCalledWith(promo);

    fireEvent.click(screen.getByRole('button', { name: /Add to Cart/i }));
    expect(onAddToCart).toHaveBeenCalledWith(promo);

    fireEvent.click(screen.getByRole('button', { name: /Dismiss Mithu recommendation/i }));
    expect(onDismiss).toHaveBeenCalledWith('prod-lays');
  });

  it('shows loading state and disables buttons while changing suggestion', () => {
    const promo = selectMithuPromoProduct({
      catalogue: CATALOGUE,
      cartItems: [],
      customerHistory: [],
      excludedProductIds: new Set(),
    })!;

    render(
      <MithuPromoPopup
        promo={promo}
        changing
        onAddToCart={vi.fn()}
        onChangeSuggestion={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByText(/Mithu is finding something special/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add to Cart/i })).toBeDisabled();
  });
});
