# Socket.IO Real-Time Architecture — DukaanMitra (Implemented)

## 1. Transport, Auth & Separation of Concerns

- **HTTP (`/api/v1/*`)**: Used for initial page loads, lists, forms, CRUD mutations, and initiating chat messages.
- **Socket.IO (`/socket.io`)**: Used for live AI token streaming, MCP tool activity updates, and real-time operational notifications.
- **Single Connection URL**: Derived in `apps/web/src/config/env.ts` from `VITE_API_BASE_URL` (using Vite proxy in local dev).
- **Cookie Authentication**: Every Socket.IO handshake verifies the HTTP-only `dm_session` cookie server-side; the browser cannot spoof a `storeId`.
- **Connection State Recovery & Resync**: Enabled `connectionStateRecovery` (2-minute window), event deduplication via `eventId`, and snapshot resynchronization via TanStack Query invalidation on reconnect.

---

## 2. Room Topology

| Room Name | Who Joins | Purpose |
| :--- | :--- | :--- |
| `store:<storeId>` | Authenticated store session (auto-joined server-side) | Inventory updates, low-stock alerts, order/bill events, supplier drafts, dashboard refreshes |
| `conversation:<conversationId>` | Active Mithu chat view (joined via `room:join` with ack) | Token-by-token AI streaming, live MCP tool execution inspector, confirmation prompts |

---

## 3. Standardized Event Contract

All server-emitted events include `{ eventId, correlationId?, timestamp }`.

### Agent & MCP Streaming Events (`conversation:<id>`)
- `agent:run:started` — `{ conversationId, agentRunId, messageId }`
- `agent:token` — `{ conversationId, messageId, delta }`
- `agent:tool:start` — `{ conversationId, server, tool, callId, reason }`
- `agent:tool:result` — `{ conversationId, server, tool, callId, durationMs, summary, ok }`
- `agent:needs-confirmation` — `{ conversationId, agentRunId, orderState }`
- `agent:run:completed` — `{ conversationId, agentRunId, messageId, content, orderState }`
- `agent:run:error` — `{ conversationId, agentRunId, message }`

### Store Operational Events (`store:<storeId>`)
- `order:created` — `{ storeId, orderId, orderNumber, status, totalPaise }`
- `order:updated` — `{ storeId, orderId, orderNumber, status, totalPaise }`
- `inventory:updated` — `{ storeId, productId, name, stockQty, reorderLevel, reason }`
- `inventory:low-stock` — `{ storeId, productId, name, stockQty, reorderLevel }`
- `bill:created` — `{ storeId, billId, billNumber, orderId, totalPaise, paymentStatus }`
- `customer:memory-updated` — `{ storeId, customerId, memoryType, key, value }`
- `supplier:draft-created` — `{ storeId, reorderId, supplierName, status }`
- `dashboard:updated` — `{ storeId, reason }`
