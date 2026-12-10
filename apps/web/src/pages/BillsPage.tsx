import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Receipt, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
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

interface BillSummary {
  id: string;
  billNumber: string;
  totalPaise: number;
  paymentStatus: string;
  paymentMethod: string | null;
  issuedAt: string;
  customerName: string | null;
}

export function BillsPage() {
  const queryClient = useQueryClient();
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.bills,
    queryFn: () => apiFetch<{ bills: BillSummary[] }>('/bills'),
  });

  const { data: detail } = useQuery({
    queryKey: queryKeys.billDetail(selectedBillId ?? ''),
    queryFn: () => apiFetch<InvoiceCardData>(`/bills/${selectedBillId}`),
    enabled: Boolean(selectedBillId),
  });

  const markPaidMutation = useMutation({
    mutationFn: ({ id, paymentMethod }: { id: string; paymentMethod: 'cash' | 'upi' }) =>
      apiFetch(`/bills/${id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({ paymentMethod }),
      }),
    onSuccess: () => {
      toast.success('Bill marked as paid');
      void queryClient.invalidateQueries({ queryKey: queryKeys.bills });
      if (selectedBillId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.billDetail(selectedBillId) });
      }
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to update bill'),
  });

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Receipt className="h-5 w-5 text-primary" />
          Bills &amp; Invoices
        </h1>
        <p className="text-sm text-muted-foreground">
          Authoritative INR invoices with PDF download and print-ready A4 / thermal layouts.
        </p>
      </div>

      <Card className="no-print">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Bill #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Total</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Issued</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    Loading bills…
                  </TableCell>
                </TableRow>
              ) : !data?.bills.length ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    No bills generated yet.
                  </TableCell>
                </TableRow>
              ) : (
                data.bills.map((bill) => (
                  <TableRow key={bill.id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      {bill.billNumber}
                    </TableCell>
                    <TableCell>{bill.customerName ?? 'Walk-in'}</TableCell>
                    <TableCell className="font-mono tabular-nums font-medium">
                      {formatInr(bill.totalPaise)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          bill.paymentStatus === 'paid'
                            ? 'success'
                            : bill.paymentStatus === 'voided'
                              ? 'destructive'
                              : 'warning'
                        }
                        className="capitalize"
                      >
                        {bill.paymentStatus}
                        {bill.paymentMethod ? ` (${bill.paymentMethod})` : ''}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(bill.issuedAt).toLocaleString('en-IN')}
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      {bill.paymentStatus !== 'paid' && bill.paymentStatus !== 'voided' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            markPaidMutation.mutate({ id: bill.id, paymentMethod: 'upi' })
                          }
                        >
                          <CheckCircle className="h-3.5 w-3.5" />
                          Mark Paid
                        </Button>
                      )}
                      <Button size="sm" variant="default" onClick={() => setSelectedBillId(bill.id)}>
                        View Invoice
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={Boolean(selectedBillId)} onOpenChange={() => setSelectedBillId(null)}>
        <DialogContent className="max-w-2xl p-0 max-h-[90vh] overflow-y-auto">
          <DialogHeader className="sr-only">
            <DialogTitle>Retail Tax Invoice</DialogTitle>
          </DialogHeader>
          {detail ? (
            <InvoiceCard data={detail} />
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
