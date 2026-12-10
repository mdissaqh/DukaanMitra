import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { InvoiceCard, type InvoiceCardData } from '@/components/billing/InvoiceCard';
import { ProductImage } from '@/components/products/ProductImage';

const SAMPLE_INVOICE: InvoiceCardData = {
  store: {
    name: 'Sharma Kirana & General Store',
    address: '14 Main Market, Indiranagar',
    phone: '+919800001111',
    gstin: '29ABCDE1234F1Z5',
  },
  bill: {
    id: 'bill-uuid-1',
    billNumber: 'BILL-1001',
    orderId: 'order-uuid-1',
    orderNumber: 'ORD-1001',
    subtotalPaise: 15000,
    taxPaise: 1800,
    discountPaise: 0,
    totalPaise: 16800,
    paymentStatus: 'paid',
    paymentMethod: 'upi',
    issuedAt: '2026-12-09T10:00:00.000Z',
  },
  customer: {
    name: 'Aarav Mehta',
    phone: '+919899001122',
  },
  items: [
    {
      id: 'item-1',
      productName: 'Maggi 2-Minute Masala Noodles',
      unit: 'packet',
      quantity: 2,
      unitPricePaise: 1400,
      taxPaise: 336,
      lineTotalPaise: 3136,
    },
  ],
};

describe('InvoiceCard & Print Portal', () => {
  it('renders clean invoice details without website branding and mounts print portal on Print A4', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    const { container } = render(<InvoiceCard data={SAMPLE_INVOICE} />);
    expect(container.textContent).toContain('Sharma Kirana & General Store');
    expect(container.textContent).toContain('BILL-1001');
    expect(container.textContent).toContain('ORD-1001');
    expect(container.textContent).toContain('Maggi 2-Minute Masala Noodles');
    expect(container.textContent).not.toContain('DukaanMitra');

    fireEvent.click(screen.getByRole('button', { name: /Print A4/i }));
    const portal = document.body.querySelector('.print-portal-root');
    expect(portal).not.toBeNull();
    expect(portal?.textContent).toContain('BILL-1001');
    expect(portal?.textContent).toContain('Maggi 2-Minute Masala Noodles');
    expect(printSpy).toHaveBeenCalledTimes(1);

    printSpy.mockRestore();
    rafSpy.mockRestore();
  });

  it('hides Print A4 and Receipt buttons when showPrintActions is false (AI chat preview)', () => {
    render(<InvoiceCard data={SAMPLE_INVOICE} compact showPrintActions={false} />);
    expect(screen.getByText(/Download PDF/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print A4/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Receipt/i })).not.toBeInTheDocument();
  });
});

describe('ProductImage multi-URL fallback', () => {
  it('switches to alternative image URL when primary image fails', () => {
    const { container } = render(
      <ProductImage
        src="https://example.com/broken.jpg"
        fallbackUrls={['https://example.com/fallback1.jpg']}
        alt="Maggi"
      />,
    );
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('src', 'https://example.com/broken.jpg');
    fireEvent.error(img!);
    const nextImg = container.querySelector('img');
    expect(nextImg).toHaveAttribute('src', 'https://example.com/fallback1.jpg');
  });
});
