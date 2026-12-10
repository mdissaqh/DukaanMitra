import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, ExternalLink } from 'lucide-react';
import { formatInr } from '@dukaanmitra/shared';
import { apiUrl } from '@/config/env';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ProductImage } from '@/components/products/ProductImage';

export interface InvoiceCardData {
  store: {
    name: string;
    address: string | null;
    phone: string;
    gstin: string | null;
    logoUrl?: string | null;
  } | null;
  bill: {
    id: string;
    billNumber: string;
    orderId: string;
    orderNumber?: string;
    subtotalPaise: number;
    taxPaise: number;
    discountPaise: number;
    promoSavingsPaise?: number;
    totalPaise: number;
    paymentStatus: string;
    paymentMethod: string | null;
    issuedAt: string;
  };
  customer: {
    name: string;
    phone?: string | null;
  } | null;
  items: Array<{
    id: string;
    productName: string;
    unit: string;
    quantity: number;
    unitPricePaise: number;
    originalUnitPricePaise?: number | null;
    promoDiscountPaise?: number;
    finalUnitPricePaise?: number | null;
    promotionType?: string | null;
    taxPaise: number;
    lineTotalPaise: number;
    imageUrl?: string | null;
  }>;
}

interface InvoiceCardProps {
  data: InvoiceCardData;
  compact?: boolean;
  showPrintActions?: boolean;
  onViewFull?: () => void;
}

function InvoiceDocumentBody({
  data,
  compact = false,
  isPrint = false,
}: {
  data: InvoiceCardData;
  compact?: boolean;
  isPrint?: boolean;
}) {
  const storeName = data.store?.name ?? 'Retail Store';
  const orderLabel = data.bill.orderNumber ?? data.bill.orderId.slice(0, 8);
  const formattedDate = new Date(data.bill.issuedAt).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className={isPrint ? 'p-6 bg-white text-gray-900' : ''}>
      {/* Store Header */}
      <div className="print-avoid-break border-b bg-secondary/25 px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {data.store?.logoUrl && (
            <img
              src={data.store.logoUrl}
              alt={storeName}
              className="h-11 w-11 rounded-lg object-contain border bg-white p-1"
            />
          )}
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              Retail Tax Invoice
            </p>
            <h3 className="text-lg font-bold tracking-tight mt-0.5">{storeName}</h3>
            {data.store?.address && (
              <p className="text-xs text-muted-foreground mt-0.5">{data.store.address}</p>
            )}
            <p className="text-xs text-muted-foreground mt-0.5">
              {data.store?.phone ? `Ph: ${data.store.phone}` : ''}
              {data.store?.gstin ? ` • GSTIN: ${data.store.gstin}` : ''}
            </p>
          </div>
        </div>

        <div className="sm:text-right space-y-1">
          <Badge
            variant={
              data.bill.paymentStatus === 'paid'
                ? 'success'
                : data.bill.paymentStatus === 'voided'
                  ? 'destructive'
                  : 'warning'
            }
            className="capitalize"
          >
            {data.bill.paymentStatus}
            {data.bill.paymentMethod ? ` (${data.bill.paymentMethod.toUpperCase()})` : ''}
          </Badge>
          <p className="font-mono text-xs font-semibold">Invoice: {data.bill.billNumber}</p>
          <p className="font-mono text-xs text-muted-foreground">Order: {orderLabel}</p>
          <p className="text-xs text-muted-foreground">Date: {formattedDate}</p>
        </div>
      </div>

      {/* Customer Meta */}
      <div className="print-avoid-break px-5 py-2.5 border-b bg-muted/15 flex flex-wrap justify-between gap-x-6 gap-y-1 text-xs text-muted-foreground">
        <span>
          Billed To:{' '}
          <strong className="text-foreground">{data.customer?.name ?? 'Walk-in Customer'}</strong>
          {data.customer?.phone ? ` (${data.customer.phone})` : ''}
        </span>
        <span>
          Payment:{' '}
          <strong className="text-foreground uppercase">
            {data.bill.paymentMethod ?? 'Pending'}
          </strong>
        </span>
      </div>

      {/* Itemized Table */}
      <div className="px-5 py-3 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-muted-foreground">
              <th className="py-2 text-left font-semibold">Product</th>
              <th className="py-2 text-right font-semibold">Qty</th>
              <th className="py-2 text-right font-semibold">Unit Price</th>
              <th className="py-2 text-right font-semibold">GST</th>
              <th className="py-2 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.items.map((item) => (
              <tr key={item.id} className="print-avoid-break">
                <td className="py-2.5 pr-3">
                  <div className="flex items-center gap-2.5">
                    {!compact && !isPrint && (
                      <ProductImage src={item.imageUrl} alt={item.productName} size="sm" />
                    )}
                    <span className="font-medium text-foreground">{item.productName}</span>
                  </div>
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {item.quantity} {item.unit}
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {(item.promoDiscountPaise ?? 0) > 0 && item.originalUnitPricePaise ? (
                    <div className="flex flex-col items-end">
                      <span className="line-through text-[10px] text-muted-foreground">
                        {formatInr(item.originalUnitPricePaise)}
                      </span>
                      <span className="font-semibold text-foreground">
                        {formatInr(item.finalUnitPricePaise ?? item.unitPricePaise)}
                      </span>
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-400">
                        -{formatInr(item.promoDiscountPaise ?? 0)}
                      </span>
                    </div>
                  ) : (
                    formatInr(item.unitPricePaise)
                  )}
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-muted-foreground">
                  {formatInr(item.taxPaise)}
                </td>
                <td className="py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                  {formatInr(item.lineTotalPaise)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals Summary */}
      <div className="print-avoid-break border-t bg-secondary/20 px-5 py-3.5 space-y-1.5 text-xs">
        <div className="flex justify-between text-muted-foreground">
          <span>Subtotal</span>
          <span className="font-mono tabular-nums">{formatInr(data.bill.subtotalPaise)}</span>
        </div>
        {(data.bill.promoSavingsPaise ?? 0) > 0 && (
          <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-medium">
            <span>Promotional Savings</span>
            <span className="font-mono tabular-nums">
              -{formatInr(data.bill.promoSavingsPaise ?? 0)}
            </span>
          </div>
        )}
        {data.bill.discountPaise > 0 && (
          <div className="flex justify-between text-success">
            <span>Discount</span>
            <span className="font-mono tabular-nums">-{formatInr(data.bill.discountPaise)}</span>
          </div>
        )}
        <div className="flex justify-between text-muted-foreground">
          <span>GST Breakdown</span>
          <span className="font-mono tabular-nums">{formatInr(data.bill.taxPaise)}</span>
        </div>
        <div className="flex justify-between text-base font-bold text-foreground pt-2 border-t">
          <span>Grand Total</span>
          <span className="font-mono tabular-nums">{formatInr(data.bill.totalPaise)}</span>
        </div>
      </div>

      <div className="print-avoid-break border-t px-5 py-2.5 text-center text-[11px] text-muted-foreground">
        Thank you for shopping with {storeName}!
      </div>
    </div>
  );
}

export function InvoiceCard({
  data,
  compact = false,
  showPrintActions = true,
  onViewFull,
}: InvoiceCardProps) {
  const [activePrintMode, setActivePrintMode] = useState<'a4' | 'receipt' | null>(null);

  useEffect(() => {
    const prevTitle = document.title;
    const onAfterPrint = () => {
      document.title = prevTitle;
      setActivePrintMode(null);
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  const handlePrint = (mode: 'a4' | 'receipt') => {
    document.title = `Invoice-${data.bill.billNumber}`;
    setActivePrintMode(mode);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
  };

  return (
    <>
      <div className="rounded-xl border bg-card text-card-foreground shadow-soft overflow-hidden">
        <InvoiceDocumentBody data={data} compact={compact} />

        {/* Actions (never printed) */}
        <div className="no-print border-t px-5 py-3 bg-card flex flex-wrap items-center justify-end gap-2">
          <a
            href={apiUrl(`/bills/${data.bill.id}/pdf`)}
            download={`Invoice-${data.bill.billNumber}.pdf`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-input bg-card px-3 py-1.5 text-xs font-medium hover:bg-accent"
          >
            <Download className="h-3.5 w-3.5" />
            Download PDF
          </a>
          {showPrintActions && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handlePrint('a4')}
                className="h-8 text-xs"
              >
                <Printer className="h-3.5 w-3.5" />
                Print A4
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handlePrint('receipt')}
                className="h-8 text-xs"
              >
                <Printer className="h-3.5 w-3.5" />
                Receipt
              </Button>
            </>
          )}
          {onViewFull && (
            <Button size="sm" variant="default" onClick={onViewFull} className="h-8 text-xs">
              <ExternalLink className="h-3.5 w-3.5" />
              View Full Invoice
            </Button>
          )}
        </div>
      </div>

      {/* Dedicated Print Portal rendered directly under document.body outside modals & #root */}
      {activePrintMode &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`print-portal-root hidden print:block ${
              activePrintMode === 'receipt' ? 'print-receipt-mode' : ''
            }`}
          >
            <InvoiceDocumentBody data={data} compact={activePrintMode === 'receipt'} isPrint />
          </div>,
          document.body,
        )}
    </>
  );
}
