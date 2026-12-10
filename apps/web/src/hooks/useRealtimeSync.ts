import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  SOCKET_EVENTS,
  formatReorderToastMessage,
  type AgentRunCompletedPayload,
  type AgentRunErrorPayload,
  type AgentTokenPayload,
  type AgentToolResultPayload,
  type AgentToolStartPayload,
  type InventoryUpdatedPayload,
  type RealtimeEnvelope,
  type ReorderEventPayload,
  type RoomJoinAck,
} from '@dukaanmitra/shared';
import { getSocket } from '@/lib/socket';
import { queryKeys } from '@/lib/queryKeys';
import { useAppStore } from '@/stores/appStore';
import { useChatStore } from '@/stores/chatStore';

export function useRealtimeSync() {
  const queryClient = useQueryClient();
  const { user, setSocketConnected } = useAppStore();
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const seenEventIds = useRef<Set<string>>(new Set());
  const hasConnectedOnce = useRef(false);

  const isDuplicate = (envelope?: Partial<RealtimeEnvelope>) => {
    const id = envelope?.eventId;
    if (!id) return false;
    if (seenEventIds.current.has(id)) return true;
    seenEventIds.current.add(id);
    if (seenEventIds.current.size > 500) {
      const first = seenEventIds.current.values().next().value;
      if (first) seenEventIds.current.delete(first);
    }
    return false;
  };

  useEffect(() => {
    if (!user) return;
    const socket = getSocket();

    const joinRooms = (convId?: string | null) => {
      socket.emit(
        SOCKET_EVENTS.ROOM_JOIN,
        { conversationId: convId ?? undefined },
        (ack: RoomJoinAck) => {
          if (!ack?.ok) {
            setSocketConnected(false);
          }
        },
      );
    };

    const onConnect = () => {
      setSocketConnected(true);
      joinRooms(useChatStore.getState().activeConversationId);
      if (hasConnectedOnce.current) {
        // Snapshot resynchronization after reconnect
        void queryClient.invalidateQueries();
      }
      hasConnectedOnce.current = true;
    };

    const onDisconnect = () => setSocketConnected(false);

    const onInventoryUpdated = (payload: InventoryUpdatedPayload) => {
      if (isDuplicate(payload)) return;
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
    };

    const onLowStock = (payload: InventoryUpdatedPayload) => {
      if (isDuplicate(payload)) return;
      toast.warning(`Low stock alert: ${payload.name} (${payload.stockQty} left)`);
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
    };

    const onOrderChange = (payload: RealtimeEnvelope) => {
      if (isDuplicate(payload)) return;
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
    };

    const onBillCreated = (
      payload: RealtimeEnvelope & { billNumber?: string; totalPaise?: number },
    ) => {
      if (isDuplicate(payload)) return;
      if (payload.billNumber) {
        toast.success(`Bill ${payload.billNumber} generated`);
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.bills });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-detail'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
    };

    const onCustomerMemory = (payload: RealtimeEnvelope) => {
      if (isDuplicate(payload)) return;
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-detail'] });
    };

    const onSupplierDraft = (payload: RealtimeEnvelope) => {
      if (isDuplicate(payload)) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    };

    const onReorderToast = (payload: Partial<ReorderEventPayload>) => {
      if (isDuplicate(payload as RealtimeEnvelope)) return;
      useAppStore.getState().incrementUnreadReorder();
      const msg = formatReorderToastMessage(payload);
      if (msg) {
        toast.info(msg);
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
      void queryClient.invalidateQueries({ queryKey: ['reorder-notifications'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
    };

    const onReorderStateSync = (payload: RealtimeEnvelope) => {
      if (isDuplicate(payload)) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
      void queryClient.invalidateQueries({ queryKey: ['reorder-notifications'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
    };

    const onDashboardUpdated = (payload: RealtimeEnvelope) => {
      if (isDuplicate(payload)) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
    };

    const onCartUpdated = (payload: RealtimeEnvelope & { conversationId?: string }) => {
      if (isDuplicate(payload)) return;
      if (payload.conversationId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.cart(payload.conversationId) });
      } else {
        void queryClient.invalidateQueries({ queryKey: ['cart'] });
      }
    };

    const onCustomerReset = (payload: RealtimeEnvelope & { conversationId?: string }) => {
      if (isDuplicate(payload)) return;
      useChatStore.getState().resetLiveState();
      if (payload.conversationId) {
        useChatStore.getState().setActiveConversationId(payload.conversationId);
      }
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-detail'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      void queryClient.invalidateQueries({ queryKey: ['conversation'] });
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
    };

    const onStoreInsightsUpdated = (payload: RealtimeEnvelope) => {
      if (isDuplicate(payload)) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.storeOverview });
    };

    const onSupplierPoEvent = (
      payload: RealtimeEnvelope & { purchaseOrderId?: string; poNumber?: string },
    ) => {
      if (isDuplicate(payload)) return;
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
      if (payload.purchaseOrderId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.purchaseOrderDetail(payload.purchaseOrderId),
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
    };

    // Agent streaming handlers
    const onRunStarted = (payload: RealtimeEnvelope & { conversationId: string }) => {
      if (isDuplicate(payload)) return;
      if (payload.conversationId === useChatStore.getState().activeConversationId) {
        useChatStore.getState().startRun();
      }
    };

    const onToken = (payload: AgentTokenPayload) => {
      if (isDuplicate(payload)) return;
      if (payload.conversationId === useChatStore.getState().activeConversationId) {
        useChatStore.getState().appendToken(payload.delta);
      }
    };

    const onToolStart = (payload: AgentToolStartPayload) => {
      if (isDuplicate(payload)) return;
      if (payload.conversationId === useChatStore.getState().activeConversationId) {
        useChatStore.getState().addToolStart({
          callId: payload.callId,
          server: payload.server,
          tool: payload.tool,
          reason: payload.reason,
          inputSummary: payload.inputSummary,
          timestamp: payload.timestamp,
        });
      }
    };

    const onToolResult = (payload: AgentToolResultPayload) => {
      if (isDuplicate(payload)) return;
      if (payload.conversationId === useChatStore.getState().activeConversationId) {
        useChatStore.getState().finishTool(payload.callId, {
          ok: payload.ok,
          durationMs: payload.durationMs,
          summary: payload.summary,
          outputSummary: payload.outputSummary,
          errorMessage: payload.errorMessage,
          timestamp: payload.timestamp,
        });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
    };

    const onNeedsConfirmation = (payload: RealtimeEnvelope & { conversationId: string }) => {
      if (isDuplicate(payload)) return;
      if (payload.conversationId === useChatStore.getState().activeConversationId) {
        useChatStore.getState().setNeedsConfirmation(true);
      }
    };

    const onRunCompleted = (payload: AgentRunCompletedPayload) => {
      if (isDuplicate(payload)) return;
      if (payload.conversationId === useChatStore.getState().activeConversationId) {
        useChatStore.getState().completeRun();
        void queryClient.invalidateQueries({
          queryKey: queryKeys.conversation(payload.conversationId),
        });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    };

    const onRunError = (payload: AgentRunErrorPayload) => {
      if (isDuplicate(payload)) return;
      if (payload.conversationId === useChatStore.getState().activeConversationId) {
        useChatStore.getState().completeRun();
        void queryClient.invalidateQueries({
          queryKey: queryKeys.conversation(payload.conversationId),
        });
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on(SOCKET_EVENTS.INVENTORY_UPDATED, onInventoryUpdated);
    socket.on(SOCKET_EVENTS.INVENTORY_LOW_STOCK, onLowStock);
    socket.on(SOCKET_EVENTS.ORDER_CREATED, onOrderChange);
    socket.on(SOCKET_EVENTS.ORDER_UPDATED, onOrderChange);
    socket.on(SOCKET_EVENTS.BILL_CREATED, onBillCreated);
    socket.on(SOCKET_EVENTS.CUSTOMER_MEMORY_UPDATED, onCustomerMemory);
    socket.on(SOCKET_EVENTS.SUPPLIER_DRAFT_CREATED, onSupplierDraft);
    socket.on(SOCKET_EVENTS.REORDER_WORKFLOW_UPDATED, onReorderStateSync);
    socket.on(SOCKET_EVENTS.DASHBOARD_UPDATED, onDashboardUpdated);
    socket.on(SOCKET_EVENTS.CART_UPDATED, onCartUpdated);
    socket.on(SOCKET_EVENTS.CUSTOMER_RESET, onCustomerReset);
    socket.on(SOCKET_EVENTS.CUSTOMER_INSIGHTS_UPDATED, onCustomerMemory);
    socket.on(SOCKET_EVENTS.STORE_INSIGHTS_UPDATED, onStoreInsightsUpdated);
    socket.on(SOCKET_EVENTS.ORDER_CHECKOUT_COMPLETED, onOrderChange);
    socket.on(SOCKET_EVENTS.INVENTORY_MOVEMENT_CREATED, onInventoryUpdated);
    socket.on(SOCKET_EVENTS.REORDER_CREATED, onReorderToast);
    socket.on(SOCKET_EVENTS.REORDER_COMPLETED, onReorderToast);
    socket.on(SOCKET_EVENTS.PURCHASE_ORDER_STATUS_UPDATED, onReorderStateSync);
    socket.on(SOCKET_EVENTS.SUPPLIER_EVALUATION_STARTED, onReorderStateSync);
    socket.on(SOCKET_EVENTS.SUPPLIER_RESPONSE_SENT, onReorderStateSync);
    socket.on(SOCKET_EVENTS.INVENTORY_RECEIPT_CREATED, onInventoryUpdated);
    socket.on(SOCKET_EVENTS.PURCHASE_ORDER_APPROVED, onSupplierPoEvent);
    socket.on(SOCKET_EVENTS.PURCHASE_ORDER_REJECTED, onSupplierPoEvent);
    socket.on(SOCKET_EVENTS.PURCHASE_ORDER_RECEIVED, onSupplierPoEvent);
    socket.on(SOCKET_EVENTS.SUPPLIER_PO_CREATED, onSupplierPoEvent);
    socket.on(SOCKET_EVENTS.SUPPLIER_PO_APPROVED, onSupplierPoEvent);
    socket.on(SOCKET_EVENTS.SUPPLIER_PO_RECEIVED, onSupplierPoEvent);
    socket.on(SOCKET_EVENTS.SUPPLIER_STOCK_REPLENISHED, onSupplierPoEvent);
    socket.on(SOCKET_EVENTS.AGENT_RUN_STARTED, onRunStarted);
    socket.on(SOCKET_EVENTS.AGENT_TOKEN, onToken);
    socket.on(SOCKET_EVENTS.AGENT_TOOL_START, onToolStart);
    socket.on(SOCKET_EVENTS.AGENT_TOOL_RESULT, onToolResult);
    socket.on(SOCKET_EVENTS.AGENT_NEEDS_CONFIRMATION, onNeedsConfirmation);
    socket.on(SOCKET_EVENTS.AGENT_RUN_COMPLETED, onRunCompleted);
    socket.on(SOCKET_EVENTS.AGENT_RUN_ERROR, onRunError);

    socket.connect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off(SOCKET_EVENTS.INVENTORY_UPDATED, onInventoryUpdated);
      socket.off(SOCKET_EVENTS.INVENTORY_LOW_STOCK, onLowStock);
      socket.off(SOCKET_EVENTS.ORDER_CREATED, onOrderChange);
      socket.off(SOCKET_EVENTS.ORDER_UPDATED, onOrderChange);
      socket.off(SOCKET_EVENTS.BILL_CREATED, onBillCreated);
      socket.off(SOCKET_EVENTS.CUSTOMER_MEMORY_UPDATED, onCustomerMemory);
      socket.off(SOCKET_EVENTS.SUPPLIER_DRAFT_CREATED, onSupplierDraft);
      socket.off(SOCKET_EVENTS.REORDER_WORKFLOW_UPDATED, onReorderStateSync);
      socket.off(SOCKET_EVENTS.DASHBOARD_UPDATED, onDashboardUpdated);
      socket.off(SOCKET_EVENTS.CART_UPDATED, onCartUpdated);
      socket.off(SOCKET_EVENTS.CUSTOMER_RESET, onCustomerReset);
      socket.off(SOCKET_EVENTS.CUSTOMER_INSIGHTS_UPDATED, onCustomerMemory);
      socket.off(SOCKET_EVENTS.STORE_INSIGHTS_UPDATED, onStoreInsightsUpdated);
      socket.off(SOCKET_EVENTS.ORDER_CHECKOUT_COMPLETED, onOrderChange);
      socket.off(SOCKET_EVENTS.INVENTORY_MOVEMENT_CREATED, onInventoryUpdated);
      socket.off(SOCKET_EVENTS.REORDER_CREATED, onReorderToast);
      socket.off(SOCKET_EVENTS.REORDER_COMPLETED, onReorderToast);
      socket.off(SOCKET_EVENTS.PURCHASE_ORDER_STATUS_UPDATED, onReorderStateSync);
      socket.off(SOCKET_EVENTS.SUPPLIER_EVALUATION_STARTED, onReorderStateSync);
      socket.off(SOCKET_EVENTS.SUPPLIER_RESPONSE_SENT, onReorderStateSync);
      socket.off(SOCKET_EVENTS.INVENTORY_RECEIPT_CREATED, onInventoryUpdated);
      socket.off(SOCKET_EVENTS.PURCHASE_ORDER_APPROVED, onSupplierPoEvent);
      socket.off(SOCKET_EVENTS.PURCHASE_ORDER_REJECTED, onSupplierPoEvent);
      socket.off(SOCKET_EVENTS.PURCHASE_ORDER_RECEIVED, onSupplierPoEvent);
      socket.off(SOCKET_EVENTS.SUPPLIER_PO_CREATED, onSupplierPoEvent);
      socket.off(SOCKET_EVENTS.SUPPLIER_PO_APPROVED, onSupplierPoEvent);
      socket.off(SOCKET_EVENTS.SUPPLIER_PO_RECEIVED, onSupplierPoEvent);
      socket.off(SOCKET_EVENTS.SUPPLIER_STOCK_REPLENISHED, onSupplierPoEvent);
      socket.off(SOCKET_EVENTS.AGENT_RUN_STARTED, onRunStarted);
      socket.off(SOCKET_EVENTS.AGENT_TOKEN, onToken);
      socket.off(SOCKET_EVENTS.AGENT_TOOL_START, onToolStart);
      socket.off(SOCKET_EVENTS.AGENT_TOOL_RESULT, onToolResult);
      socket.off(SOCKET_EVENTS.AGENT_NEEDS_CONFIRMATION, onNeedsConfirmation);
      socket.off(SOCKET_EVENTS.AGENT_RUN_COMPLETED, onRunCompleted);
      socket.off(SOCKET_EVENTS.AGENT_RUN_ERROR, onRunError);
      socket.disconnect();
      setSocketConnected(false);
    };
  }, [user, queryClient, setSocketConnected]);

  // Re-join conversation room whenever activeConversationId changes
  useEffect(() => {
    if (!user || !activeConversationId) return;
    const socket = getSocket();
    if (socket.connected) {
      socket.emit(SOCKET_EVENTS.ROOM_JOIN, { conversationId: activeConversationId });
    }
  }, [user, activeConversationId]);
}
