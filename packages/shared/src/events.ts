export const SOCKET_EVENTS = {
  ROOM_JOIN: 'room:join',
  ROOM_JOINED: 'room:joined',

  // Agent & MCP streaming events (Phase 4 standardized contract)
  AGENT_RUN_STARTED: 'agent:run:started',
  AGENT_TOKEN: 'agent:token',
  AGENT_TOOL_START: 'agent:tool:start',
  AGENT_TOOL_RESULT: 'agent:tool:result',
  AGENT_NEEDS_CONFIRMATION: 'agent:needs-confirmation',
  AGENT_RUN_COMPLETED: 'agent:run:completed',
  AGENT_RUN_ERROR: 'agent:run:error',

  // Store operational events
  ORDER_CREATED: 'order:created',
  ORDER_UPDATED: 'order:updated',
  ORDER_CHECKOUT_COMPLETED: 'order:checkout-completed',
  ORDER_CHECKOUT_FAILED: 'order:checkout-failed',
  CART_UPDATED: 'cart:updated',
  CART_ITEM_ADDED: 'cart:item_added',
  CART_ITEM_REMOVED: 'cart:item_removed',
  INVENTORY_UPDATED: 'inventory:updated',
  INVENTORY_MOVEMENT_CREATED: 'inventory:movement-created',
  INVENTORY_LOW_STOCK: 'inventory:low-stock',
  BILL_CREATED: 'bill:created',
  CUSTOMER_RESET: 'customer:reset',
  CUSTOMER_MEMORY_UPDATED: 'customer:memory-updated',
  CUSTOMER_INSIGHTS_UPDATED: 'customer:insights-updated',
  STORE_INSIGHTS_UPDATED: 'store:insights-updated',
  SUPPLIER_DRAFT_CREATED: 'supplier:draft-created',
  SUPPLIER_PO_CREATED: 'supplier:purchase-order-created',
  SUPPLIER_PO_APPROVED: 'supplier:purchase-order-approved',
  SUPPLIER_PO_RECEIVED: 'supplier:purchase-order-received',
  SUPPLIER_STOCK_REPLENISHED: 'supplier:stock-replenished',
  REORDER_CREATED: 'reorder:created',
  REORDER_DETECTED: 'reorder:detected',
  REORDER_SUPPLIER_SELECTED: 'reorder:supplier_selected',
  REORDER_REQUEST_SENT: 'reorder:request_sent',
  SUPPLIER_REQUEST_RECEIVED: 'supplier:request_received',
  SUPPLIER_EVALUATION_STARTED: 'supplier:evaluation_started',
  SUPPLIER_RESPONSE_SENT: 'supplier:response_sent',
  REORDER_RESPONSE_RECEIVED: 'reorder:response_received',
  PURCHASE_ORDER_STATUS_UPDATED: 'purchase_order:status_updated',
  PURCHASE_ORDER_APPROVED: 'purchase_order:approved',
  PURCHASE_ORDER_REJECTED: 'purchase_order:rejected',
  PURCHASE_ORDER_RECEIVED: 'purchase_order:received',
  INVENTORY_RECEIPT_CREATED: 'inventory:receipt_created',
  REORDER_COMPLETED: 'reorder:completed',
  REORDER_FAILED: 'reorder:failed',
  REORDER_WORKFLOW_UPDATED: 'reorder:workflow:updated',
  DASHBOARD_UPDATED: 'dashboard:updated',
} as const;

export type McpServerDomain = 'inventory' | 'billing' | 'memory' | 'supplier';

export interface RealtimeEnvelope {
  eventId: string;
  correlationId?: string;
  timestamp: string;
}

export interface RoomJoinPayload {
  conversationId?: string;
  supplierId?: string;
}

export interface RoomJoinAck {
  ok: boolean;
  storeId?: string;
  conversationId?: string | null;
  supplierId?: string | null;
  error?: string;
}

export interface AgentRunStartedPayload extends RealtimeEnvelope {
  conversationId: string;
  agentRunId: string;
  messageId: string;
}

export interface AgentTokenPayload extends RealtimeEnvelope {
  conversationId: string;
  messageId: string;
  delta: string;
}

export interface AgentToolStartPayload extends RealtimeEnvelope {
  conversationId: string;
  server: McpServerDomain;
  tool: string;
  callId: string;
  reason: string;
  inputSummary?: Record<string, unknown>;
}

export interface AgentToolResultPayload extends RealtimeEnvelope {
  conversationId: string;
  server: McpServerDomain;
  tool: string;
  callId: string;
  durationMs: number;
  summary: string;
  outputSummary?: Record<string, unknown>;
  errorMessage?: string;
  ok: boolean;
}

export interface AgentRunCompletedPayload extends RealtimeEnvelope {
  conversationId: string;
  agentRunId: string;
  messageId: string;
  content: string;
  orderState: string;
}

export interface AgentRunErrorPayload extends RealtimeEnvelope {
  conversationId: string;
  agentRunId: string;
  message: string;
}

export interface InventoryUpdatedPayload extends RealtimeEnvelope {
  storeId: string;
  productId: string;
  name: string;
  stockQty: number;
  reorderLevel: number;
  reason: string;
}

export interface OrderUpdatedPayload extends RealtimeEnvelope {
  storeId: string;
  orderId: string;
  orderNumber: string;
  status: string;
  totalPaise: number;
}

export interface ReorderEventPayload extends RealtimeEnvelope {
  storeId: string;
  purchaseOrderId: string;
  poNumber: string;
  productId: string;
  productName: string;
  sku?: string;
  unit: string;
  requestedQuantity: number;
  approvedQuantity: number | null;
  unfulfilledQuantity: number | null;
  currentQty?: number;
  threshold?: number;
  supplierId: string;
  supplierName: string;
  status: string;
  workflowStatus: string;
  approvalStatus?: string | null;
  approvalReason?: string | null;
  eventType: string;
}

function safeNonEmptyString(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed && trimmed !== 'undefined' && trimmed !== 'null' && trimmed !== '[object Object]') {
      return trimmed;
    }
  }
  return fallback;
}

function safePositiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }
  return null;
}

export function formatReorderToastMessage(payload: Partial<ReorderEventPayload>): string | null {
  const poNumber = safeNonEmptyString(payload.poNumber, '');
  const productName = safeNonEmptyString(payload.productName, '');
  if (!poNumber || !productName) return null;

  const supplierName = safeNonEmptyString(payload.supplierName, 'Supplier information unavailable');
  const unit = safeNonEmptyString(payload.unit, 'units');
  const requestedQty = safePositiveInt(payload.requestedQuantity);
  const approvedQty =
    typeof payload.approvedQuantity === 'number' && Number.isFinite(payload.approvedQuantity)
      ? Math.max(0, Math.round(payload.approvedQuantity))
      : null;

  if (payload.eventType === SOCKET_EVENTS.REORDER_COMPLETED || payload.workflowStatus === 'COMPLETED') {
    if (payload.approvalStatus === 'PARTIALLY_APPROVED' && approvedQty !== null && requestedQty !== null) {
      const reason = safeNonEmptyString(payload.approvalReason, 'Limited warehouse availability.');
      return `${poNumber}: Supplier approved ${approvedQty} of ${requestedQty} ${unit} (${productName}). Reason: ${reason}`;
    }
    if (payload.approvalStatus === 'APPROVED' && requestedQty !== null) {
      return `${poNumber}: Supplier approved the complete order of ${requestedQty} ${unit} (${productName}).`;
    }
    if (payload.approvalStatus === 'REJECTED') {
      const reason = safeNonEmptyString(payload.approvalReason, 'Product unavailable from supplier.');
      return `${poNumber}: Supplier could not fulfil ${productName}. ${reason}`;
    }
  }

  if (requestedQty !== null) {
    return `Auto-Reorder ${poNumber}: ${requestedQty} ${unit} × ${productName} → ${supplierName}`;
  }

  return `Auto-Reorder ${poNumber}: ${productName} → ${supplierName}`;
}
