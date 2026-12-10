import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClipboardList,
  Copy,
  Send,
  Eye,
  CheckCircle2,
  PackageCheck,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatInr } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { ProductImage } from '@/components/products/ProductImage';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface PurchaseOrderRow {
  id: string;
  poNumber: string;
  supplierName: string;
  status: string;
  triggerSource: string;
  estimatedTotalPaise: number;
  createdAt: string;
  messageDraft?: { draftBody: string; status: string } | null;
}

interface PurchaseOrderDetailResponse {
  purchaseOrder: PurchaseOrderRow & {
    sentAt?: string | null;
    approvedAt?: string | null;
    receivedAt?: string | null;
    supplierNotes?: string | null;
  };
  supplier: { id: string; name: string; phone: string | null } | null;
  items: Array<{
    id: string;
    productId: string;
    sku: string;
    productName: string;
    unit: string;
    imageUrl: string | null;
    currentStockQty: number;
    requestedQuantity: number;
    approvedQuantity: number;
    receivedQuantity: number;
    unitCostPaise: number;
    status: string;
    note?: string | null;
    supplierBatchesJson?: Array<{
      batchNumber: string;
      quantity: number;
      expiryDate: string | null;
    }>;
  }>;
}

function getStatusVariant(status: string) {
  const s = status.toUpperCase();
  if (s === 'RECEIVED' || s === 'APPROVED') return 'success' as const;
  if (s === 'REJECTED' || s === 'CANCELLED' || s === 'UNAVAILABLE') return 'destructive' as const;
  return 'warning' as const;
}

export function PurchaseOrdersPage() {
  const queryClient = useQueryClient();
  const [selectedPo, setSelectedPo] = useState<PurchaseOrderRow | null>(null);
  const [modalTab, setModalTab] = useState<'details' | 'approve' | 'message'>('details');
  const [editedMsg, setEditedMsg] = useState('');
  const [supplierNotes, setSupplierNotes] = useState('');
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [approvalEdits, setApprovalEdits] = useState<
    Record<
      string,
      { approvedQuantity: number; status: 'APPROVED' | 'PARTIALLY_APPROVED' | 'UNAVAILABLE' }
    >
  >({});

  const { data } = useQuery({
    queryKey: queryKeys.suppliers,
    queryFn: () => apiFetch<{ purchaseOrders: PurchaseOrderRow[] }>('/suppliers'),
  });

  const { data: poDetail, isLoading: detailLoading } = useQuery({
    queryKey: queryKeys.purchaseOrderDetail(selectedPo?.id ?? ''),
    queryFn: () =>
      apiFetch<PurchaseOrderDetailResponse>(`/suppliers/purchase-orders/${selectedPo?.id}`),
    enabled: Boolean(selectedPo?.id),
  });

  useEffect(() => {
    if (!poDetail?.items) return;
    const next: Record<
      string,
      { approvedQuantity: number; status: 'APPROVED' | 'PARTIALLY_APPROVED' | 'UNAVAILABLE' }
    > = {};
    for (const item of poDetail.items) {
      const qty = item.approvedQuantity > 0 ? item.approvedQuantity : item.requestedQuantity;
      next[item.productId] = {
        approvedQuantity: qty,
        status:
          qty <= 0
            ? 'UNAVAILABLE'
            : qty < item.requestedQuantity
              ? 'PARTIALLY_APPROVED'
              : 'APPROVED',
      };
    }
    setApprovalEdits(next);
    setSupplierNotes(poDetail.purchaseOrder.supplierNotes ?? '');
  }, [poDetail]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
    if (selectedPo?.id) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.purchaseOrderDetail(selectedPo.id),
      });
    }
    void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
  };

  const markSentMutation = useMutation({
    mutationFn: ({ id, customMessage }: { id: string; customMessage: string }) =>
      apiFetch(`/suppliers/purchase-orders/${id}/mark-sent`, {
        method: 'POST',
        body: JSON.stringify({ customMessage }),
      }),
    onSuccess: () => {
      toast.success('Dispatch / order confirmed as sent to supplier');
      invalidateAll();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to update PO'),
  });

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      const items = (poDetail?.items ?? []).map((it) => {
        const ed = approvalEdits[it.productId] ?? {
          approvedQuantity: it.requestedQuantity,
          status: 'APPROVED' as const,
        };
        if (ed.approvedQuantity < 0 || ed.approvedQuantity > it.requestedQuantity) {
          throw new Error(
            `Approved quantity for ${it.productName} must be between 0 and ${it.requestedQuantity}.`,
          );
        }
        return {
          productId: it.productId,
          requestedQuantity: it.requestedQuantity,
          approvedQuantity: ed.approvedQuantity,
          unit: it.unit,
          status: ed.status,
          note: supplierNotes.trim() || undefined,
        };
      });
      return apiFetch<{
        purchaseOrder: { poNumber: string; status: string };
      }>(`/suppliers/purchase-orders/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          supplierId: poDetail?.supplier?.id,
          items,
        }),
      });
    },
    onSuccess: (res) => {
      toast.success(`${res.purchaseOrder.poNumber} updated (${res.purchaseOrder.status})`);
      invalidateAll();
      setModalTab('details');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Supplier approval failed'),
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ purchaseOrder: { poNumber: string; status: string } }>(
        `/suppliers/purchase-orders/${id}/reject`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: rejectReason.trim() || 'Rejected by supplier' }),
        },
      ),
    onSuccess: (res) => {
      setRejectConfirmOpen(false);
      setRejectReason('');
      toast.success(`${res.purchaseOrder.poNumber} marked as rejected`);
      invalidateAll();
      setModalTab('details');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to reject PO'),
  });

  const [receiptBatches, setReceiptBatches] = useState<
    Record<string, { batchNumber: string; expiryDate: string }>
  >({});

  const receiveMutation = useMutation({
    mutationFn: (id: string) => {
      const items = (poDetail?.items ?? [])
        .map((it) => {
          const target = it.approvedQuantity > 0 ? it.approvedQuantity : it.requestedQuantity;
          const remaining = Math.max(0, target - it.receivedQuantity);
          if (remaining <= 0) return null;
          const custom = receiptBatches[it.productId];
          if (custom?.batchNumber?.trim() || custom?.expiryDate?.trim()) {
            return {
              productId: it.productId,
              receivedQuantity: remaining,
              batches: [
                {
                  batchNumber: custom.batchNumber?.trim() || undefined,
                  quantity: remaining,
                  expiryDate: custom.expiryDate?.trim() || null,
                },
              ],
            };
          }
          return { productId: it.productId, receivedQuantity: remaining };
        })
        .filter(Boolean);
      return apiFetch<{ poNumber: string; status: string; receivedItems: Array<{ receivedDelta: number }> }>(
        `/suppliers/purchase-orders/${id}/receive`,
        { method: 'POST', body: JSON.stringify({ items }) },
      );
    },
    onSuccess: (res) => {
      const totalUnits = (res.receivedItems ?? []).reduce((s, r) => s + r.receivedDelta, 0);
      toast.success(
        totalUnits > 0
          ? `${res.poNumber}: Received ${totalUnits} units into inventory!`
          : `${res.poNumber}: All approved units were already received.`,
      );
      invalidateAll();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Goods receipt failed'),
  });

  const poItems = poDetail?.items ?? [];
  const totalApprovedValuePaise = poItems.reduce((sum, it) => {
    const qty = approvalEdits[it.productId]?.approvedQuantity ?? it.requestedQuantity;
    return sum + qty * it.unitCostPaise;
  }, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-primary" />
          Purchase Orders &amp; Supplier Approvals
        </h1>
        <p className="text-sm text-muted-foreground">
          Review, approve, partially approve, reject, dispatch, and receive supplier purchase orders.
        </p>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>PO Number</TableHead>
                <TableHead>Order Date</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Total Value</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data?.purchaseOrders.length ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                    No purchase orders yet. Drop stock below 5 units or draft one from Suppliers.
                  </TableCell>
                </TableRow>
              ) : (
                data.purchaseOrders.map((po) => (
                  <TableRow key={po.id}>
                    <TableCell className="font-mono text-xs font-semibold whitespace-nowrap">
                      {po.poNumber}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(po.createdAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </TableCell>
                    <TableCell className="font-medium">{po.supplierName}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[11px] whitespace-nowrap">
                        {po.triggerSource === 'auto_low_stock' ? 'Auto Reorder' : 'Manual'}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono tabular-nums whitespace-nowrap">
                      {formatInr(po.estimatedTotalPaise)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={getStatusVariant(po.status)} className="text-[11px] whitespace-nowrap">
                        {po.status.replace(/_/g, ' ')}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedPo(po);
                          setModalTab('details');
                          setRejectConfirmOpen(false);
                          setEditedMsg(po.messageDraft?.draftBody ?? '');
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Review &amp; Approve
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={Boolean(selectedPo)} onOpenChange={() => setSelectedPo(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pr-6">
              <span>{selectedPo?.poNumber}</span>
              <span className="text-muted-foreground font-normal">•</span>
              <span>{selectedPo?.supplierName}</span>
              {poDetail?.purchaseOrder.status && (
                <Badge variant={getStatusVariant(poDetail.purchaseOrder.status)}>
                  {poDetail.purchaseOrder.status.replace(/_/g, ' ')}
                </Badge>
              )}
            </DialogTitle>
          </DialogHeader>

          {selectedPo && (
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap gap-2 border-b pb-3">
                {(
                  [
                    { id: 'details', label: 'Order Items & Receipt' },
                    { id: 'approve', label: 'Supplier Approval' },
                    { id: 'message', label: 'Message & Dispatch' },
                  ] as const
                ).map((t) => (
                  <Button
                    key={t.id}
                    size="sm"
                    variant={modalTab === t.id ? 'default' : 'outline'}
                    onClick={() => setModalTab(t.id)}
                  >
                    {t.label}
                  </Button>
                ))}
              </div>

              {detailLoading ? (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  Loading purchase order details…
                </p>
              ) : (
                <>
                  {modalTab === 'details' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="rounded-lg border bg-secondary/20 p-3">
                          <p className="text-muted-foreground">Order Date</p>
                          <p className="font-semibold mt-1">
                            {new Date(selectedPo.createdAt).toLocaleDateString('en-IN')}
                          </p>
                        </div>
                        <div className="rounded-lg border bg-secondary/20 p-3">
                          <p className="text-muted-foreground">Estimated Value</p>
                          <p className="font-semibold font-mono mt-1">
                            {formatInr(selectedPo.estimatedTotalPaise)}
                          </p>
                        </div>
                        <div className="rounded-lg border bg-secondary/20 p-3">
                          <p className="text-muted-foreground">Approved At</p>
                          <p className="font-semibold mt-1">
                            {poDetail?.purchaseOrder.approvedAt
                              ? new Date(poDetail.purchaseOrder.approvedAt).toLocaleDateString('en-IN')
                              : 'Pending'}
                          </p>
                        </div>
                        <div className="rounded-lg border bg-secondary/20 p-3">
                          <p className="text-muted-foreground">Received At</p>
                          <p className="font-semibold mt-1">
                            {poDetail?.purchaseOrder.receivedAt
                              ? new Date(poDetail.purchaseOrder.receivedAt).toLocaleDateString('en-IN')
                              : 'Pending'}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-lg border overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Product</TableHead>
                              <TableHead>SKU</TableHead>
                              <TableHead className="text-right">Requested</TableHead>
                              <TableHead className="text-right">Approved</TableHead>
                              <TableHead className="text-right">Received</TableHead>
                              <TableHead className="text-right">Unit Cost</TableHead>
                              <TableHead className="text-right">Line Total</TableHead>
                              <TableHead>Status</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {poItems.map((item) => {
                              const effectiveQty =
                                item.approvedQuantity > 0
                                  ? item.approvedQuantity
                                  : item.requestedQuantity;
                              return (
                                <TableRow key={item.id}>
                                  <TableCell>
                                    <div className="flex items-center gap-2.5 min-w-[160px]">
                                      <ProductImage
                                        src={item.imageUrl}
                                        alt={item.productName}
                                        size="sm"
                                      />
                                      <div>
                                        <p className="font-medium text-xs">{item.productName}</p>
                                        <p className="text-[11px] text-muted-foreground">
                                          In stock: {item.currentStockQty} {item.unit}
                                        </p>
                                      </div>
                                    </div>
                                  </TableCell>
                                  <TableCell className="font-mono text-xs">{item.sku}</TableCell>
                                  <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                    {item.requestedQuantity} {item.unit}
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                    {item.approvedQuantity} {item.unit}
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                    {item.receivedQuantity} {item.unit}
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                    {formatInr(item.unitCostPaise)}
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-xs font-semibold whitespace-nowrap">
                                    {formatInr(effectiveQty * item.unitCostPaise)}
                                  </TableCell>
                                  <TableCell>
                                    <Badge variant={getStatusVariant(item.status)} className="text-[10px]">
                                      {item.status.replace(/_/g, ' ')}
                                    </Badge>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setModalTab('approve')}
                        >
                          Open Approval Controls
                        </Button>
                        {poItems.some(
                          (it) =>
                            Math.max(
                              0,
                              (it.approvedQuantity > 0 ? it.approvedQuantity : it.requestedQuantity) -
                                it.receivedQuantity,
                            ) > 0 &&
                            poDetail?.purchaseOrder.status.toUpperCase() !== 'REJECTED',
                        ) && (
                          <div className="w-full space-y-2 border-t pt-3">
                            <p className="text-xs font-semibold">
                              Supplier Batch &amp; Expiry Details (optional per line)
                            </p>
                            <div className="space-y-2">
                              {poItems
                                .filter(
                                  (it) =>
                                    Math.max(
                                      0,
                                      (it.approvedQuantity > 0
                                        ? it.approvedQuantity
                                        : it.requestedQuantity) - it.receivedQuantity,
                                    ) > 0,
                                )
                                .map((it) => (
                                  <div
                                    key={it.id}
                                    className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center rounded border p-2 text-xs"
                                  >
                                    <span className="font-medium truncate">
                                      {it.productName} (
                                      {Math.max(
                                        0,
                                        (it.approvedQuantity > 0
                                          ? it.approvedQuantity
                                          : it.requestedQuantity) - it.receivedQuantity,
                                      )}{' '}
                                      {it.unit})
                                    </span>
                                    <Input
                                      className="h-8 text-xs"
                                      placeholder="Supplier Batch #"
                                      value={receiptBatches[it.productId]?.batchNumber ?? ''}
                                      onChange={(e) =>
                                        setReceiptBatches((prev) => ({
                                          ...prev,
                                          [it.productId]: {
                                            batchNumber: e.target.value,
                                            expiryDate: prev[it.productId]?.expiryDate ?? '',
                                          },
                                        }))
                                      }
                                    />
                                    <Input
                                      className="h-8 text-xs"
                                      type="date"
                                      aria-label={`Expiry date for ${it.productName}`}
                                      value={receiptBatches[it.productId]?.expiryDate ?? ''}
                                      onChange={(e) =>
                                        setReceiptBatches((prev) => ({
                                          ...prev,
                                          [it.productId]: {
                                            batchNumber: prev[it.productId]?.batchNumber ?? '',
                                            expiryDate: e.target.value,
                                          },
                                        }))
                                      }
                                    />
                                  </div>
                                ))}
                            </div>
                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                disabled={receiveMutation.isPending}
                                onClick={() => receiveMutation.mutate(selectedPo.id)}
                              >
                                <PackageCheck className="h-4 w-4" />
                                {receiveMutation.isPending
                                  ? 'Receiving…'
                                  : 'Record Goods Receipt into Stock'}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {modalTab === 'approve' && (
                    <div className="space-y-4">
                      <p className="text-xs text-muted-foreground">
                        Confirm the supplier&apos;s approved quantities for each item. Approved
                        quantities cannot exceed the requested quantity.
                      </p>

                      <div className="space-y-3">
                        {poItems.map((item) => {
                          const edit = approvalEdits[item.productId] ?? {
                            approvedQuantity: item.requestedQuantity,
                            status: 'APPROVED' as const,
                          };
                          const isInvalid =
                            edit.approvedQuantity < 0 ||
                            edit.approvedQuantity > item.requestedQuantity;
                          return (
                            <div
                              key={item.productId}
                              className="rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <ProductImage
                                  src={item.imageUrl}
                                  alt={item.productName}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold truncate">{item.productName}</p>
                                  <p className="text-xs text-muted-foreground">
                                    SKU: <span className="font-mono">{item.sku}</span> • Requested:{' '}
                                    <strong>
                                      {item.requestedQuantity} {item.unit}
                                    </strong>{' '}
                                    @ {formatInr(item.unitCostPaise)}
                                  </p>
                                  {isInvalid && (
                                    <p className="text-xs text-destructive mt-1">
                                      Must be between 0 and {item.requestedQuantity}.
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <div className="flex items-center gap-1.5">
                                  <label
                                    htmlFor={`qty-${item.productId}`}
                                    className="text-xs text-muted-foreground"
                                  >
                                    Approved Qty
                                  </label>
                                  <Input
                                    id={`qty-${item.productId}`}
                                    type="number"
                                    min={0}
                                    max={item.requestedQuantity}
                                    value={edit.approvedQuantity}
                                    onChange={(e) => {
                                      const val = Math.max(0, Number(e.target.value) || 0);
                                      setApprovalEdits((prev) => ({
                                        ...prev,
                                        [item.productId]: {
                                          approvedQuantity: val,
                                          status:
                                            val === 0
                                              ? 'UNAVAILABLE'
                                              : val < item.requestedQuantity
                                                ? 'PARTIALLY_APPROVED'
                                                : 'APPROVED',
                                        },
                                      }));
                                    }}
                                    className="h-8 w-20 text-xs font-mono"
                                  />
                                </div>

                                <select
                                  value={edit.status}
                                  onChange={(e) =>
                                    setApprovalEdits((prev) => ({
                                      ...prev,
                                      [item.productId]: {
                                        ...edit,
                                        status: e.target.value as
                                          | 'APPROVED'
                                          | 'PARTIALLY_APPROVED'
                                          | 'UNAVAILABLE',
                                      },
                                    }))
                                  }
                                  className="h-8 rounded-md border bg-card px-2.5 text-xs"
                                  aria-label={`Approval status for ${item.productName}`}
                                >
                                  <option value="APPROVED">Approve Full</option>
                                  <option value="PARTIALLY_APPROVED">Partial Approve</option>
                                  <option value="UNAVAILABLE">Unavailable</option>
                                </select>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="rounded-xl border bg-secondary/20 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold">Confirmation Summary</p>
                          <p className="text-muted-foreground">
                            Approved Order Total:{' '}
                            <strong className="font-mono text-foreground">
                              {formatInr(totalApprovedValuePaise)}
                            </strong>
                          </p>
                        </div>
                        <Input
                          value={supplierNotes}
                          onChange={(e) => setSupplierNotes(e.target.value)}
                          placeholder="Optional supplier dispatch note…"
                          className="h-8 sm:w-64 text-xs"
                        />
                      </div>

                      {!rejectConfirmOpen ? (
                        <div className="flex flex-wrap justify-between gap-2 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => setRejectConfirmOpen(true)}
                            disabled={rejectMutation.isPending}
                          >
                            <XCircle className="h-4 w-4" />
                            Reject PO
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={approveMutation.isPending}
                            onClick={() => approveMutation.mutate(selectedPo.id)}
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            {approveMutation.isPending
                              ? 'Saving Approval…'
                              : 'Confirm Supplier Approval'}
                          </Button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 space-y-2.5">
                          <p className="text-xs font-semibold text-destructive flex items-center gap-1.5">
                            <AlertTriangle className="h-4 w-4" />
                            Confirm Purchase Order Rejection
                          </p>
                          <Input
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="Reason for rejection (e.g., Out of stock at distributor)…"
                            className="h-8 text-xs bg-card"
                          />
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setRejectConfirmOpen(false)}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={rejectMutation.isPending}
                              onClick={() => rejectMutation.mutate(selectedPo.id)}
                            >
                              {rejectMutation.isPending ? 'Rejecting…' : 'Confirm Reject PO'}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {modalTab === 'message' && (
                    <div className="space-y-4">
                      <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                        External WhatsApp Business API is not configured. Message is in{' '}
                        <strong>Draft / Demo Simulation</strong> mode.
                      </div>
                      <textarea
                        rows={7}
                        value={editedMsg}
                        onChange={(e) => setEditedMsg(e.target.value)}
                        className="w-full rounded-xl border border-input bg-secondary/30 p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          variant="outline"
                          onClick={() => {
                            void navigator.clipboard.writeText(editedMsg);
                            toast.success('Copied draft to clipboard');
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Copy Draft
                        </Button>
                        <Button
                          onClick={() =>
                            markSentMutation.mutate({ id: selectedPo.id, customMessage: editedMsg })
                          }
                          disabled={markSentMutation.isPending}
                        >
                          <Send className="h-3.5 w-3.5" />
                          Confirm Dispatch &amp; Mark Sent
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
