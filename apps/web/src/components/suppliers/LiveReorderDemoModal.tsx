import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Package,
  Pause,
  Play,
  RotateCcw,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';
import { SOCKET_EVENTS, type AiCommunicationMessage } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const WORKFLOW_STAGES = [
  { key: 'DETECTING_LOW_STOCK', label: 'Detecting Low Stock' },
  { key: 'FINDING_SUPPLIER', label: 'Finding Supplier' },
  { key: 'SENDING_REQUEST', label: 'Sending Request' },
  { key: 'SUPPLIER_EVALUATING', label: 'Checking Availability' },
  { key: 'SUPPLIER_RESPONDED', label: 'Supplier Responded' },
  { key: 'PROCESSING_APPROVAL', label: 'Updating PO' },
  { key: 'COMPLETED', label: 'Completed' },
] as const;

export interface ReplayPoData {
  id: string;
  poNumber: string;
  supplierName: string;
  productName?: string;
  requestedQuantity?: number;
  approvedQuantity?: number | null;
  rejectedQuantity?: number | null;
  status: string;
  approvalStatus?: string | null;
  approvalReason?: string | null;
  workflowStatus?: string | null;
  aiCommunicationJson?: AiCommunicationMessage[] | null;
}

interface LiveReorderDemoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productId?: string;
  /** Opens a specific persisted/active PO from "See Live" without creating a duplicate PO */
  targetPo?: ReplayPoData | null;
  replayPo?: ReplayPoData | null;
  onWorkflowFinished?: () => void;
}

export function LiveReorderDemoModal({
  open,
  onOpenChange,
  productId,
  targetPo,
  replayPo,
  onWorkflowFinished,
}: LiveReorderDemoModalProps) {
  const isReplay = Boolean(replayPo);
  const activeTarget = targetPo ?? replayPo ?? null;
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentStage, setCurrentStage] = useState<string>('DETECTING_LOW_STOCK');
  const [messages, setMessages] = useState<AiCommunicationMessage[]>([]);
  const [poInfo, setPoInfo] = useState<{
    purchaseOrderId?: string;
    poNumber?: string;
    supplierName?: string;
    productName?: string;
    requestedQty?: number;
    approvedQty?: number;
    unfulfilledQty?: number;
    status?: string;
    approvalStatus?: string | null;
    approvalReason?: string | null;
  }>({});
  const replayIndexRef = useRef(0);
  const startedPoRef = useRef<string | null>(null);

  // Initialize state when opening
  useEffect(() => {
    if (!open) {
      startedPoRef.current = null;
      return;
    }
    setError(null);
    setPaused(false);

    if (replayPo) {
      setMessages([]);
      replayIndexRef.current = 0;
      setCurrentStage('DETECTING_LOW_STOCK');
      const reqQty = replayPo.requestedQuantity ?? 0;
      const appQty = replayPo.approvedQuantity ?? undefined;
      setPoInfo({
        purchaseOrderId: replayPo.id,
        poNumber: replayPo.poNumber,
        supplierName: replayPo.supplierName,
        productName: replayPo.productName,
        requestedQty: reqQty || undefined,
        approvedQty: appQty,
        unfulfilledQty:
          appQty !== undefined && reqQty ? Math.max(0, reqQty - appQty) : replayPo.rejectedQuantity ?? undefined,
        status: replayPo.status,
        approvalStatus: replayPo.approvalStatus,
        approvalReason: replayPo.approvalReason,
      });
      setRunning(true);
      return;
    }

    if (targetPo) {
      const existingMsgs = targetPo.aiCommunicationJson ?? [];
      setMessages(existingMsgs);
      const isDone = targetPo.workflowStatus === 'COMPLETED';
      setCurrentStage(isDone ? 'COMPLETED' : targetPo.workflowStatus ?? 'SUPPLIER_EVALUATING');
      const reqQty = targetPo.requestedQuantity ?? 0;
      const appQty = targetPo.approvedQuantity ?? undefined;
      setPoInfo({
        purchaseOrderId: targetPo.id,
        poNumber: targetPo.poNumber,
        supplierName: targetPo.supplierName,
        productName: targetPo.productName,
        requestedQty: reqQty || undefined,
        approvedQty: appQty,
        unfulfilledQty:
          appQty !== undefined && reqQty ? Math.max(0, reqQty - appQty) : targetPo.rejectedQuantity ?? undefined,
        status: targetPo.status,
        approvalStatus: targetPo.approvalStatus,
        approvalReason: targetPo.approvalReason,
      });
      setRunning(!isDone);

      if (
        targetPo.workflowStatus === 'AWAITING_DEMO_START' &&
        startedPoRef.current !== targetPo.id
      ) {
        startedPoRef.current = targetPo.id;
        setCurrentStage('SENDING_REQUEST');
        setRunning(true);
        void apiFetch<{
          alreadyCompleted: boolean;
          reorder: {
            purchaseOrderId?: string;
            poNumber?: string;
            supplierName?: string;
            productName: string;
            reorderQty: number;
            status: string;
            approvedQty?: number;
            communication?: AiCommunicationMessage[];
          };
        }>(`/suppliers/purchase-orders/${targetPo.id}/start-demo`, {
          method: 'POST',
        })
          .then((res) => {
            if (Array.isArray(res.reorder.communication)) {
              setMessages(res.reorder.communication);
            }
            setCurrentStage('COMPLETED');
            setRunning(false);
            onWorkflowFinished?.();
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : 'Failed to start live reorder';
            if (msg.toLowerCase().includes('already in progress')) {
              // Another client/tab started it — stay connected to live Socket.IO events
              setCurrentStage('SUPPLIER_EVALUATING');
              return;
            }
            setError(msg);
            setCurrentStage('FAILED');
            setRunning(false);
          });
        return;
      }

      // Fetch latest persisted PO state in case messages arrived before modal opened
      void apiFetch<{
        purchaseOrder: {
          id: string;
          poNumber: string;
          status: string;
          workflowStatus: string;
          approvalStatus: string | null;
          approvalReason: string | null;
          approvedQuantity: number | null;
          rejectedQuantity: number | null;
          aiCommunicationJson: AiCommunicationMessage[] | null;
        };
        supplier: { name: string } | null;
        items: Array<{ productName: string; requestedQuantity: number; approvedQuantity: number }>;
      }>(`/suppliers/purchase-orders/${targetPo.id}`)
        .then((res) => {
          const item = res.items[0];
          const rQty = item?.requestedQuantity ?? reqQty;
          const aQty = res.purchaseOrder.approvedQuantity ?? item?.approvedQuantity ?? undefined;
          if (Array.isArray(res.purchaseOrder.aiCommunicationJson)) {
            setMessages(res.purchaseOrder.aiCommunicationJson);
          }
          const done = res.purchaseOrder.workflowStatus === 'COMPLETED';
          setCurrentStage(done ? 'COMPLETED' : res.purchaseOrder.workflowStatus);
          setRunning(!done);
          setPoInfo({
            purchaseOrderId: res.purchaseOrder.id,
            poNumber: res.purchaseOrder.poNumber,
            supplierName: res.supplier?.name ?? targetPo.supplierName,
            productName: item?.productName ?? targetPo.productName,
            requestedQty: rQty || undefined,
            approvedQty: aQty,
            unfulfilledQty:
              aQty !== undefined && rQty
                ? Math.max(0, rQty - aQty)
                : res.purchaseOrder.rejectedQuantity ?? undefined,
            status: res.purchaseOrder.status,
            approvalStatus: res.purchaseOrder.approvalStatus,
            approvalReason: res.purchaseOrder.approvalReason,
          });
        })
        .catch(() => {
          // Keep initial snapshot on transient fetch error
        });
      return;
    }

    setMessages([]);
    setPoInfo({});
    setCurrentStage('DETECTING_LOW_STOCK');
    setRunning(false);
  }, [open, replayPo, targetPo]);

  // Progressive Replay timer when in replay mode
  useEffect(() => {
    if (!open || !isReplay || !replayPo || paused || !running) return;
    const allMsgs = replayPo.aiCommunicationJson ?? [];
    if (allMsgs.length === 0) {
      setCurrentStage('COMPLETED');
      setRunning(false);
      return;
    }

    const timer = setInterval(() => {
      const idx = replayIndexRef.current;
      if (idx >= allMsgs.length) {
        setCurrentStage('COMPLETED');
        setRunning(false);
        clearInterval(timer);
        return;
      }
      const nextMsg = allMsgs[idx]!;
      replayIndexRef.current = idx + 1;
      setMessages((prev) => (prev.some((m) => m.id === nextMsg.id) ? prev : [...prev, nextMsg]));
      if (idx === 0) setCurrentStage('SENDING_REQUEST');
      else if (idx === 1) setCurrentStage('SUPPLIER_EVALUATING');
      else if (idx === 2) setCurrentStage('SUPPLIER_RESPONDED');
      else setCurrentStage('COMPLETED');
    }, 850);

    return () => clearInterval(timer);
  }, [open, isReplay, replayPo, paused, running]);

  // Live Socket.IO listener for real-time AI-to-AI events
  useEffect(() => {
    if (!open || isReplay) return;
    const socket = getSocket();

    const matchesTarget = (poId?: string) => {
      if (!activeTarget?.id) return true;
      return !poId || poId === activeTarget.id;
    };

    const addMsg = (msg?: AiCommunicationMessage) => {
      if (!msg) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    };

    const onDetected = (p: { productName?: string; workflowStatus?: string }) => {
      if (activeTarget?.id) return;
      setCurrentStage(p.workflowStatus ?? 'DETECTING_LOW_STOCK');
      if (p.productName) setPoInfo((prev) => ({ ...prev, productName: p.productName }));
    };
    const onSupplierSelected = (p: { supplierName?: string; workflowStatus?: string }) => {
      if (activeTarget?.id) return;
      setCurrentStage(p.workflowStatus ?? 'FINDING_SUPPLIER');
      if (p.supplierName) setPoInfo((prev) => ({ ...prev, supplierName: p.supplierName }));
    };
    const onRequestSent = (p: {
      purchaseOrderId?: string;
      poNumber?: string;
      productName?: string;
      supplierName?: string;
      requestedQuantity?: number;
      message?: AiCommunicationMessage;
    }) => {
      if (!matchesTarget(p.purchaseOrderId)) return;
      setCurrentStage('SENDING_REQUEST');
      setPoInfo((prev) => ({
        ...prev,
        purchaseOrderId: p.purchaseOrderId ?? prev.purchaseOrderId,
        poNumber: p.poNumber ?? prev.poNumber,
        productName: p.productName ?? prev.productName,
        supplierName: p.supplierName ?? prev.supplierName,
        requestedQty:
          typeof p.requestedQuantity === 'number' && Number.isFinite(p.requestedQuantity)
            ? p.requestedQuantity
            : prev.requestedQty,
      }));
      addMsg(p.message);
    };
    const onEvaluating = (p: { purchaseOrderId?: string; message?: AiCommunicationMessage }) => {
      if (!matchesTarget(p.purchaseOrderId)) return;
      setCurrentStage('SUPPLIER_EVALUATING');
      addMsg(p.message);
    };
    const onSupplierResponse = (p: {
      purchaseOrderId?: string;
      message?: AiCommunicationMessage;
      supplierName?: string;
    }) => {
      if (!matchesTarget(p.purchaseOrderId)) return;
      setCurrentStage('SUPPLIER_RESPONDED');
      if (p.supplierName) setPoInfo((prev) => ({ ...prev, supplierName: p.supplierName }));
      addMsg(p.message);
    };
    const onStatusUpdated = (p: {
      purchaseOrderId?: string;
      status?: string;
      approvalStatus?: string;
      approvalReason?: string;
      approvedQuantity?: number;
      rejectedQuantity?: number;
    }) => {
      if (!matchesTarget(p.purchaseOrderId)) return;
      setCurrentStage('PROCESSING_APPROVAL');
      setPoInfo((prev) => ({
        ...prev,
        status: p.status ?? prev.status,
        approvalStatus: p.approvalStatus ?? prev.approvalStatus,
        approvalReason: p.approvalReason ?? prev.approvalReason,
        approvedQty: p.approvedQuantity ?? prev.approvedQty,
        unfulfilledQty: p.rejectedQuantity ?? prev.unfulfilledQty,
      }));
    };
    const onCompleted = (p: {
      purchaseOrderId?: string;
      poNumber?: string;
      supplierName?: string;
      productName?: string;
      requestedQuantity?: number;
      status?: string;
      approvalStatus?: string;
      approvalReason?: string;
      approvedQuantity?: number;
      unfulfilledQuantity?: number;
      rejectedQuantity?: number;
      communication?: AiCommunicationMessage[];
    }) => {
      if (!matchesTarget(p.purchaseOrderId)) return;
      setCurrentStage('COMPLETED');
      setRunning(false);
      setPoInfo((prev) => ({
        ...prev,
        purchaseOrderId: p.purchaseOrderId ?? prev.purchaseOrderId,
        poNumber: p.poNumber ?? prev.poNumber,
        supplierName: p.supplierName ?? prev.supplierName,
        productName: p.productName ?? prev.productName,
        requestedQty:
          typeof p.requestedQuantity === 'number' && Number.isFinite(p.requestedQuantity)
            ? p.requestedQuantity
            : prev.requestedQty,
        status: p.status ?? prev.status,
        approvalStatus: p.approvalStatus ?? prev.approvalStatus,
        approvalReason: p.approvalReason ?? prev.approvalReason,
        approvedQty:
          typeof p.approvedQuantity === 'number' && Number.isFinite(p.approvedQuantity)
            ? p.approvedQuantity
            : prev.approvedQty,
        unfulfilledQty:
          typeof p.unfulfilledQuantity === 'number' && Number.isFinite(p.unfulfilledQuantity)
            ? p.unfulfilledQuantity
            : typeof p.rejectedQuantity === 'number' && Number.isFinite(p.rejectedQuantity)
              ? p.rejectedQuantity
              : prev.unfulfilledQty,
      }));
      if (Array.isArray(p.communication)) {
        setMessages(p.communication);
      }
      onWorkflowFinished?.();
    };
    const onFailed = (p: { purchaseOrderId?: string; reason?: string }) => {
      if (!matchesTarget(p.purchaseOrderId)) return;
      setCurrentStage('FAILED');
      setRunning(false);
      setError(p.reason ?? 'Reorder workflow failed');
    };

    socket.on(SOCKET_EVENTS.REORDER_DETECTED, onDetected);
    socket.on(SOCKET_EVENTS.REORDER_SUPPLIER_SELECTED, onSupplierSelected);
    socket.on(SOCKET_EVENTS.REORDER_REQUEST_SENT, onRequestSent);
    socket.on(SOCKET_EVENTS.SUPPLIER_EVALUATION_STARTED, onEvaluating);
    socket.on(SOCKET_EVENTS.SUPPLIER_RESPONSE_SENT, onSupplierResponse);
    socket.on(SOCKET_EVENTS.PURCHASE_ORDER_STATUS_UPDATED, onStatusUpdated);
    socket.on(SOCKET_EVENTS.REORDER_COMPLETED, onCompleted);
    socket.on(SOCKET_EVENTS.REORDER_FAILED, onFailed);

    return () => {
      socket.off(SOCKET_EVENTS.REORDER_DETECTED, onDetected);
      socket.off(SOCKET_EVENTS.REORDER_SUPPLIER_SELECTED, onSupplierSelected);
      socket.off(SOCKET_EVENTS.REORDER_REQUEST_SENT, onRequestSent);
      socket.off(SOCKET_EVENTS.SUPPLIER_EVALUATION_STARTED, onEvaluating);
      socket.off(SOCKET_EVENTS.SUPPLIER_RESPONSE_SENT, onSupplierResponse);
      socket.off(SOCKET_EVENTS.PURCHASE_ORDER_STATUS_UPDATED, onStatusUpdated);
      socket.off(SOCKET_EVENTS.REORDER_COMPLETED, onCompleted);
      socket.off(SOCKET_EVENTS.REORDER_FAILED, onFailed);
    };
  }, [open, isReplay, activeTarget?.id, onWorkflowFinished]);

  const startLiveWorkflow = async () => {
    setError(null);
    setMessages([]);
    setCurrentStage('DETECTING_LOW_STOCK');
    setRunning(true);
    try {
      const res = await apiFetch<{
        reorder: {
          purchaseOrderId?: string;
          poNumber?: string;
          supplierName?: string;
          productName: string;
          reorderQty: number;
          status: string;
          approvedQty?: number;
          communication?: AiCommunicationMessage[];
        };
      }>('/suppliers/live-demo', {
        method: 'POST',
        body: JSON.stringify(productId ? { productId } : {}),
      });
      const rQty = res.reorder.reorderQty;
      const aQty = res.reorder.approvedQty;
      setPoInfo({
        purchaseOrderId: res.reorder.purchaseOrderId,
        poNumber: res.reorder.poNumber,
        supplierName: res.reorder.supplierName,
        productName: res.reorder.productName,
        requestedQty: rQty,
        approvedQty: aQty,
        unfulfilledQty: aQty !== undefined ? Math.max(0, rQty - aQty) : undefined,
        status: res.reorder.status,
      });
      if (res.reorder.communication) {
        setMessages(res.reorder.communication);
      }
      setCurrentStage('COMPLETED');
      setRunning(false);
      onWorkflowFinished?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start live reorder workflow');
      setCurrentStage('FAILED');
      setRunning(false);
    }
  };

  const activeStageIdx = useMemo(() => {
    const idx = WORKFLOW_STAGES.findIndex((s) => s.key === currentStage);
    return idx === -1 ? 0 : idx;
  }, [currentStage]);

  const displayApprovalStatus = poInfo.approvalStatus ?? poInfo.status;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Bot className="h-5 w-5 text-primary" />
              AI Store Agent ↔ AI Supplier Agent
            </DialogTitle>
            {isReplay ? (
              <Badge variant="secondary" className="text-[11px]">
                REPLAY MODE — Recorded Timeline (No New PO)
              </Badge>
            ) : (
              <Badge variant={currentStage === 'COMPLETED' ? 'success' : 'default'}>
                {currentStage === 'SUPPLIER_EVALUATING'
                  ? 'Checking Availability…'
                  : currentStage === 'COMPLETED'
                    ? (displayApprovalStatus ?? 'COMPLETED').replace(/_/g, ' ')
                    : currentStage.replace(/_/g, ' ')}
              </Badge>
            )}
          </div>
        </DialogHeader>

        {/* Agent Participants Header */}
        <div className="grid grid-cols-2 gap-3 rounded-xl border bg-secondary/25 p-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Store className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold">AI Store Agent</p>
              <p className="text-[11px] text-muted-foreground truncate">
                Store Owner Assistant •{' '}
                {poInfo.productName ? `Restocking ${poInfo.productName}` : 'Monitors stock < 10'}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2.5 text-right">
            <div className="min-w-0">
              <p className="text-xs font-bold">AI Supplier Agent</p>
              <p className="text-[11px] text-muted-foreground truncate">
                {poInfo.supplierName ?? 'Awaiting supplier selection'}
              </p>
            </div>
            <div className="h-9 w-9 rounded-full bg-emerald-500/15 text-emerald-700 flex items-center justify-center shrink-0">
              <Truck className="h-4 w-4" />
            </div>
          </div>
        </div>

        {/* Live Progress Pipeline */}
        <div className="flex flex-wrap items-center gap-1.5">
          {WORKFLOW_STAGES.map((st, idx) => {
            const done = currentStage === 'COMPLETED' || idx < activeStageIdx;
            const active = idx === activeStageIdx && running;
            return (
              <div
                key={st.key}
                className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium border ${
                  done
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : active
                      ? 'bg-primary/10 border-primary/40 text-primary animate-pulse'
                      : 'bg-muted/40 border-border text-muted-foreground'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                ) : active ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : null}
                {st.label}
              </div>
            );
          })}
        </div>

        {/* Live Communication Thread */}
        <div className="rounded-xl border bg-background/60 p-4 space-y-3 min-h-[210px] max-h-[320px] overflow-y-auto">
          {messages.length === 0 && !running && !error && (
            <div className="py-10 text-center space-y-2">
              <Bot className="h-8 w-8 mx-auto text-primary/60" />
              <p className="text-sm font-medium">Ready to start autonomous AI-to-AI reorder</p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Click <strong>GO – Start Live Reorder</strong> to watch the AI Store Agent detect
                low stock (&lt; 10), contact the supplier, and negotiate availability in real time.
              </p>
            </div>
          )}

          {messages.map((m) => {
            const isStore = m.senderRole === 'store_agent';
            return (
              <div key={m.id} className={`flex ${isStore ? 'justify-start' : 'justify-end'}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs border shadow-xs ${
                    isStore
                      ? 'bg-card border-primary/25 rounded-bl-sm'
                      : 'bg-emerald-50/70 border-emerald-200 text-emerald-950 rounded-br-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span className="font-bold text-[11px]">{m.senderName}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(m.timestamp).toLocaleTimeString('en-IN')}
                    </span>
                  </div>
                  <p className="leading-relaxed">{m.content}</p>
                  {m.poNumber && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {m.poNumber}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {m.stage.replace(/_/g, ' ')}
                      </Badge>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {running && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground pt-1">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <span>
                {currentStage === 'SUPPLIER_EVALUATING'
                  ? 'AI Supplier Agent checking warehouse stock…'
                  : 'AI agents negotiating purchase order…'}
              </span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
              <XCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Structured Purchase Order Summary */}
        {(poInfo.poNumber || poInfo.requestedQty !== undefined) && (
          <div className="rounded-xl border bg-secondary/20 p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                Purchase Order Summary {poInfo.poNumber ? `(${poInfo.poNumber})` : ''}
              </span>
              {displayApprovalStatus && (
                <Badge
                  variant={
                    displayApprovalStatus === 'REJECTED'
                      ? 'destructive'
                      : displayApprovalStatus === 'PARTIALLY_APPROVED'
                        ? 'warning'
                        : 'success'
                  }
                >
                  {displayApprovalStatus.replace(/_/g, ' ')}
                </Badge>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border bg-card p-2">
                <p className="text-[10px] text-muted-foreground">Requested Qty</p>
                <p className="font-mono font-bold text-sm">{poInfo.requestedQty ?? '—'}</p>
              </div>
              <div className="rounded-lg border bg-card p-2">
                <p className="text-[10px] text-muted-foreground">Approved Qty</p>
                <p className="font-mono font-bold text-sm text-emerald-700">
                  {poInfo.approvedQty ?? 'Pending'}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-2">
                <p className="text-[10px] text-muted-foreground">Unfulfilled Qty</p>
                <p className="font-mono font-bold text-sm text-amber-700">
                  {poInfo.unfulfilledQty ?? '—'}
                </p>
              </div>
            </div>
            {poInfo.approvalReason && (
              <p className="text-[11px] text-muted-foreground">
                <strong>Supplier Reason:</strong> {poInfo.approvalReason}
              </p>
            )}
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
          <div className="flex items-center gap-2">
            {!isReplay && !targetPo && (
              <Button size="sm" onClick={startLiveWorkflow} disabled={running}>
                {running ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Running…
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    {messages.length > 0 ? 'Run Another Reorder' : 'GO – Start Live Reorder'}
                  </>
                )}
              </Button>
            )}

            {isReplay && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPaused((p) => !p)}
                  disabled={!running}
                >
                  {paused ? (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setMessages([]);
                    replayIndexRef.current = 0;
                    setPaused(false);
                    setCurrentStage('DETECTING_LOW_STOCK');
                    setRunning(true);
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Replay Again
                </Button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link to="/purchase-orders" onClick={() => onOpenChange(false)}>
                <ClipboardList className="h-3.5 w-3.5" />
                View Purchase Order
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/inventory" onClick={() => onOpenChange(false)}>
                <Package className="h-3.5 w-3.5" />
                View Final Inventory
              </Link>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
