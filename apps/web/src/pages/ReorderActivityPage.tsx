import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  RefreshCw,
  CheckCircle2,
  ArrowDown,
  Truck,
  Play,
  Eye,
  Bot,
  Clock,
  Loader2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatInr, type AiCommunicationMessage } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ProductImage } from '@/components/products/ProductImage';
import {
  LiveReorderDemoModal,
  type ReplayPoData,
} from '@/components/suppliers/LiveReorderDemoModal';

interface ReorderPoItem {
  id: string;
  poNumber: string;
  supplierName: string;
  status: string;
  workflowStatus?: string;
  approvalStatus?: string | null;
  approvalReason?: string | null;
  currentStockSnapshot?: number | null;
  thresholdSnapshot?: number | null;
  triggerSource: string;
  estimatedTotalPaise: number;
  approvedQuantity?: number | null;
  rejectedQuantity?: number | null;
  createdAt: string;
  items?: Array<{
    id: string;
    productId: string;
    productName: string;
    unit: string;
    requestedQuantity: number;
    approvedQuantity: number;
    imageUrl?: string | null;
  }>;
  workflowTraceJson?: Array<{
    step: string;
    label: string;
    timestamp: string;
  }> | null;
  aiCommunicationJson?: AiCommunicationMessage[] | null;
  messageDraft?: { draftBody: string; status: string } | null;
}

export function ReorderActivityPage() {
  const queryClient = useQueryClient();
  const [liveModalOpen, setLiveModalOpen] = useState(false);
  const [targetPo, setTargetPo] = useState<ReplayPoData | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.suppliers,
    queryFn: () => apiFetch<{ purchaseOrders: ReorderPoItem[] }>('/suppliers'),
  });

  const automatedPos = (data?.purchaseOrders ?? []).filter(
    (po) =>
      po.triggerSource === 'auto_low_stock' ||
      (po.workflowTraceJson?.length ?? 0) > 0 ||
      (po.aiCommunicationJson?.length ?? 0) > 0,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <RefreshCw className="h-5 w-5 text-primary" />
            Automated Reorder Activity
          </h1>
          <p className="text-sm text-muted-foreground">
            Judge-controlled live AI Store Agent ↔ AI Supplier Agent negotiation (threshold &lt; 10).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setTargetPo(null);
              setLiveModalOpen(true);
            }}
          >
            <Play className="h-4 w-4" />
            Quick Demo Run
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/purchase-orders">
              <Truck className="h-4 w-4" />
              All Purchase Orders
            </Link>
          </Button>
        </div>
      </div>

      <LiveReorderDemoModal
        open={liveModalOpen}
        onOpenChange={(open) => {
          setLiveModalOpen(open);
          if (!open) setTargetPo(null);
        }}
        targetPo={targetPo}
        onWorkflowFinished={() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
          void queryClient.invalidateQueries({ queryKey: ['reorder-notifications'] });
          void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
        }}
      />

      {isLoading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading reorder workflows…
          </CardContent>
        </Card>
      ) : automatedPos.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <RefreshCw className="h-8 w-8 mx-auto text-muted-foreground/50" />
            <p className="text-sm font-medium">No automated reorder workflows triggered yet</p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              When a customer checkout reduces a product&apos;s stock below 10, a pending reorder
              appears here with <strong>GO – Watch Live Reorder</strong> so judges can start and
              watch the live AI-to-AI negotiation.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {automatedPos.map((po) => {
            const firstItem = po.items?.[0];
            const wfStatus = po.workflowStatus ?? 'COMPLETED';
            const isPendingDemo = wfStatus === 'AWAITING_DEMO_START';
            const isInProgress = wfStatus === 'IN_PROGRESS';
            const isCompleted = wfStatus === 'COMPLETED';
            const requestedQty = firstItem?.requestedQuantity ?? 0;
            const approvedQty = po.approvedQuantity ?? firstItem?.approvedQuantity ?? null;
            const threshold = po.thresholdSnapshot ?? 10;

            const openPoModal = () => {
              setTargetPo({
                id: po.id,
                poNumber: po.poNumber,
                supplierName: po.supplierName,
                productName: firstItem?.productName,
                requestedQuantity: requestedQty,
                approvedQuantity: approvedQty,
                rejectedQuantity: po.rejectedQuantity,
                status: po.status,
                approvalStatus: po.approvalStatus,
                approvalReason: po.approvalReason,
                workflowStatus: wfStatus,
                aiCommunicationJson: po.aiCommunicationJson,
              });
              setLiveModalOpen(true);
            };

            return (
              <Card
                key={po.id}
                className={isPendingDemo ? 'border-amber-300/80 bg-amber-50/30 shadow-xs' : ''}
              >
                <CardHeader className="pb-3 border-b">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {firstItem && (
                        <ProductImage
                          src={firstItem.imageUrl}
                          alt={firstItem.productName}
                          size="sm"
                        />
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-base">
                            {firstItem?.productName ?? po.poNumber}
                          </CardTitle>
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {po.poNumber}
                          </Badge>
                        </div>
                        <CardDescription className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                          <span>
                            Supplier: <strong>{po.supplierName}</strong>
                          </span>
                          {po.currentStockSnapshot !== null &&
                            po.currentStockSnapshot !== undefined && (
                              <span>
                                Stock: <strong>{po.currentStockSnapshot}</strong> (threshold &lt;{' '}
                                {threshold})
                              </span>
                            )}
                          <span>
                            Requested: <strong>{requestedQty}</strong> {firstItem?.unit ?? 'units'}
                          </span>
                          {isCompleted && approvedQty !== null && (
                            <span>
                              Approved: <strong>{approvedQty}</strong> / {requestedQty}
                            </span>
                          )}
                          <span>
                            Est. Value:{' '}
                            <strong className="font-mono">
                              {formatInr(po.estimatedTotalPaise)}
                            </strong>
                          </span>
                          <span>
                            Triggered: {new Date(po.createdAt).toLocaleString('en-IN')}
                          </span>
                        </CardDescription>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isPendingDemo ? (
                        <Badge variant="warning" className="gap-1">
                          <Clock className="h-3 w-3" />
                          AWAITING LIVE DEMONSTRATION
                        </Badge>
                      ) : isInProgress ? (
                        <Badge variant="default" className="gap-1 animate-pulse">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          IN PROGRESS
                        </Badge>
                      ) : (
                        <Badge
                          variant={
                            po.approvalStatus === 'REJECTED' || po.status === 'REJECTED'
                              ? 'destructive'
                              : po.approvalStatus === 'PARTIALLY_APPROVED'
                                ? 'warning'
                                : 'success'
                          }
                        >
                          {(po.approvalStatus ?? po.status).replace(/_/g, ' ')}
                        </Badge>
                      )}

                      {isPendingDemo && (
                        <Button size="sm" onClick={openPoModal} className="gap-1.5">
                          <Play className="h-3.5 w-3.5" />
                          GO – Watch Live Reorder
                        </Button>
                      )}
                      {isInProgress && (
                        <Button size="sm" variant="default" onClick={openPoModal} className="gap-1.5">
                          <Eye className="h-3.5 w-3.5" />
                          Watch Live
                        </Button>
                      )}
                      {isCompleted && (
                        <Button size="sm" variant="outline" onClick={openPoModal} className="gap-1.5">
                          <Eye className="h-3.5 w-3.5" />
                          View Conversation
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="pt-4 grid gap-6 lg:grid-cols-12">
                  <div className="lg:col-span-6 space-y-2">
                    {(po.workflowTraceJson ?? []).map((step, idx) => (
                      <div key={`${step.step}-${idx}`} className="space-y-1">
                        <div className="flex items-start gap-2.5 rounded-lg border bg-secondary/25 px-3 py-2">
                          <CheckCircle2 className="h-4 w-4 text-success shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold">
                                {step.step}
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                {new Date(step.timestamp).toLocaleTimeString('en-IN')}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground">{step.label}</p>
                          </div>
                        </div>
                        {idx < (po.workflowTraceJson?.length ?? 0) - 1 && (
                          <div className="flex justify-center">
                            <ArrowDown className="h-3.5 w-3.5 text-muted-foreground/60" />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="lg:col-span-6 space-y-2">
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Bot className="h-3.5 w-3.5 text-primary" />
                      AI-to-AI Communication Log
                    </p>
                    {po.aiCommunicationJson && po.aiCommunicationJson.length > 0 ? (
                      <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
                        {po.aiCommunicationJson.map((m) => (
                          <div key={m.id} className="text-xs border-b last:border-0 pb-2 last:pb-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold">{m.senderName}</span>
                              <span className="text-[10px] text-muted-foreground">
                                {new Date(m.timestamp).toLocaleTimeString('en-IN')}
                              </span>
                            </div>
                            <p className="text-muted-foreground mt-0.5">{m.content}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed bg-muted/20 p-4 text-xs text-muted-foreground">
                        {isPendingDemo
                          ? 'Supplier negotiation has not started yet. Click "GO – Watch Live Reorder" to start the live AI Store Agent ↔ AI Supplier Agent conversation.'
                          : 'No conversation messages recorded.'}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
