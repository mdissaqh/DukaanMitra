import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShoppingBag, Eye, Receipt } from 'lucide-react';
import { formatInr } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InvoiceCard, type InvoiceCardData } from '@/components/billing/InvoiceCard';

interface OrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  totalPaise: number;
  customerName: string | null;
  createdAt: string;
}

export function OrdersPage() {
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [invoiceBillId, setInvoiceBillId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.orders(statusFilter || 'all'),
    queryFn: () => {
      const qs = statusFilter ? `?status=${statusFilter}` : '';
      return apiFetch<{ orders: OrderSummary[] }>(`/orders${qs}`);
    },
  });

  const { data: detail } = useQuery({
    queryKey: queryKeys.orderDetail(selectedOrderId ?? ''),
    queryFn: () =>
      apiFetch<{
        order: OrderSummary & { subtotalPaise: number; taxPaise: number; discountPaise: number };
        billId?: string | null;
        billNumber?: string | null;
        items: Array<{
          id: string;
          productNameSnapshot: string;
          quantity: number;
          unitPricePaise: number;
          lineTotalPaise: number;
        }>;
      }>(`/orders/${selectedOrderId}`),
    enabled: Boolean(selectedOrderId),
  });

  const { data: invoiceDetail } = useQuery({
    queryKey: queryKeys.billDetail(invoiceBillId ?? ''),
    queryFn: () => apiFetch<InvoiceCardData>(`/bills/${invoiceBillId}`),
    enabled: Boolean(invoiceBillId),
  });

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-primary" />
            Orders
          </h1>
          <p className="text-sm text-muted-foreground">
            Track customer drafts, confirmed orders, and cancellations in real time.
          </p>
        </div>

        <div className="flex gap-2">
          {['', 'draft', 'confirmed', 'cancelled'].map((s) => (
            <Button
              key={s || 'all'}
              size="sm"
              variant={statusFilter === s ? 'default' : 'outline'}
              onClick={() => setStatusFilter(s)}
              className="capitalize"
            >
              {s || 'All'}
            </Button>
          ))}
        </div>
      </div>

      <Card className="no-print">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Total</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    Loading orders…
                  </TableCell>
                </TableRow>
              ) : !data?.orders.length ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    No orders found for this filter.
                  </TableCell>
                </TableRow>
              ) : (
                data.orders.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      {order.orderNumber}
                    </TableCell>
                    <TableCell>{order.customerName ?? 'Walk-in Customer'}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          order.status === 'confirmed'
                            ? 'success'
                            : order.status === 'cancelled'
                              ? 'destructive'
                              : 'warning'
                        }
                        className="capitalize"
                      >
                        {order.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono tabular-nums font-medium">
                      {formatInr(order.totalPaise)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(order.createdAt).toLocaleString('en-IN')}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedOrderId(order.id)}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={Boolean(selectedOrderId)} onOpenChange={() => setSelectedOrderId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Order {detail?.order.orderNumber}</DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-3 text-sm pt-2">
              <div className="space-y-1.5">
                {detail.items.map((it) => (
                  <div key={it.id} className="flex justify-between border-b pb-1.5">
                    <span>
                      {it.productNameSnapshot} × {it.quantity}
                    </span>
                    <span className="font-mono">{formatInr(it.lineTotalPaise)}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1 text-xs text-muted-foreground pt-2">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono">{formatInr(detail.order.subtotalPaise)}</span>
                </div>
                <div className="flex justify-between">
                  <span>GST</span>
                  <span className="font-mono">{formatInr(detail.order.taxPaise)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-foreground pt-1 border-t">
                  <span>Grand Total</span>
                  <span className="font-mono">{formatInr(detail.order.totalPaise)}</span>
                </div>
              </div>
              {detail.billId && (
                <div className="flex justify-end pt-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      const bid = detail.billId!;
                      setSelectedOrderId(null);
                      setInvoiceBillId(bid);
                    }}
                  >
                    <Receipt className="h-4 w-4" />
                    View / Print Invoice ({detail.billNumber})
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(invoiceBillId)} onOpenChange={() => setInvoiceBillId(null)}>
        <DialogContent className="max-w-2xl p-0 max-h-[90vh] overflow-y-auto">
          <DialogHeader className="sr-only">
            <DialogTitle>Retail Tax Invoice</DialogTitle>
          </DialogHeader>
          {invoiceDetail ? (
            <InvoiceCard data={invoiceDetail} />
          ) : (
            <div className="p-8 text-center text-sm text-muted-foreground">
              Loading invoice…
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
