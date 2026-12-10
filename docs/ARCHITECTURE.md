# System Architecture — DukaanMitra

## 1. High-Level Overview

DukaanMitra is a TypeScript **pnpm monorepo** with three workspace packages:
- `apps/web` — React + Vite + Tailwind + shadcn/ui frontend.
- `apps/api` — Fastify backend hosting the REST API, Socket.IO server, Gemini Agent Orchestrator, unified MCP Client Manager, Drizzle ORM data layer, and **four logically isolated MCP servers**.
- `packages/shared` — Shared Zod schemas, TypeScript domain types, Socket.IO event contracts, and MCP tool constants.

```mermaid
flowchart LR
    Browser["React Frontend (apps/web)\nTanStack Query + Zustand + Socket.IO Client"]
    Proxy["Vite Dev Proxy / Origin\n(/api, /socket.io)"]
    Fastify["Fastify Backend (apps/api)"]
    Socket["Socket.IO Server\n(Rooms & Streaming)"]
    Agent["Mithu Agent Orchestrator\n(@google/genai: gemini-3.5-flash-lite)"]
    MCPClient["Unified MCP Client Manager\n(StreamableHTTPClientTransport)"]

    subgraph MCP["4 Isolated MCP Servers (Same Node.js Origin)"]
        Inv["Inventory MCP\n/mcp/inventory"]
        Bill["Billing MCP\n/mcp/billing"]
        Mem["Customer Memory MCP\n/mcp/customers"]
        Sup["Supplier MCP\n/mcp/suppliers"]
    end

    Services["Deterministic Business Services\n(Tx, Idempotency, Audit, Pricing)"]
    PG[("PostgreSQL\n(Drizzle ORM)")]

    Browser <-->|"HTTP /api & WS /socket.io"| Proxy
    Proxy <--> Fastify
    Fastify <--> Socket
    Fastify --> Agent
    Agent <-->|"Function Calling"| MCPClient
    MCPClient <-->|"Streamable HTTP"| Inv
    MCPClient <-->|"Streamable HTTP"| Bill
    MCPClient <-->|"Streamable HTTP"| Mem
    MCPClient <-->|"Streamable HTTP"| Sup
    Inv --> Services
    Bill --> Services
    Mem --> Services
    Sup --> Services
    Services <--> PG
```

---

## 2. How the Core Technologies Interact

1. **React (`apps/web`)**:
   - Uses **TanStack Query** for initial data fetching and cache invalidation over HTTP (`/api/*`).
   - Uses **Zustand** for client UI state (active `storeId`, Mithu personality mode, live agent typing/tool-call indicators).
   - Uses **Socket.IO Client** to subscribe to store & conversation rooms (`store:<storeId>`, `conversation:<conversationId>`) for live AI token streaming, MCP tool pills, and real-time inventory/order/alert updates.
   - **Never** calls MCP endpoints directly and **never** holds database or Gemini credentials.

2. **Node.js + Fastify (`apps/api`)**:
   - Exposes versioned REST endpoints (`/api/v1/*`) for conventional CRUD, initial page loads, and store management.
   - Hosts the **Socket.IO** server on the same HTTP server instance.
   - Mounts the **four MCP server modules** at `/mcp/inventory`, `/mcp/billing`, `/mcp/memory`, and `/mcp/supplier` using `@modelcontextprotocol/sdk`'s `StreamableHTTPServerTransport`.

3. **Gemini (`@google/genai`, `gemini-3.5-flash-lite`)**:
   - The **Mithu Agent Orchestrator** loads conversation history, store personality mode, and the aggregated tool declarations from the four MCP servers.
   - Gemini decides which MCP tools to call (e.g., `identify_customer`, `recall_usual_item`, `search_products`, `check_stock`).
   - Tool execution happens via the backend **MCP Client** over Streamable HTTP, and results are fed back to Gemini until a final Hinglish/Hindi/English response is streamed to the client via Socket.IO.

4. **PostgreSQL + Drizzle ORM**:
   - Single source of truth for all stores, products, customers, memories, conversations, orders, bills, suppliers, inventory movements, idempotency keys, and audit logs.
   - Every mutating operation uses Zod validation, store-level isolation (`store_id`), database transactions, and idempotency keys.

---

## 3. Complete Customer-Order Execution Flow

Example customer message:
> *"Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha."*

1. **HTTP + Socket.IO Initiation**:
   - Frontend sends `POST /api/v1/chat/messages` (with `storeId`, `conversationId`, `customerPhone`, `message`, `idempotencyKey`).
   - Backend persists the customer message, returns `202 Accepted`, and begins async orchestration while emitting `agent:status` (`thinking`) to `conversation:<id>`.
2. **Customer Identification & Memory Recall (Customer Memory MCP)**:
   - Mithu calls `identify_customer` → finds customer record.
   - Mithu calls `recall_usual_item` (`query: "biscuit"`) → discovers the customer usually buys *Parle-G Gold 250g*.
3. **Inventory & Availability Check (Inventory MCP)**:
   - Mithu calls `search_products` + `check_stock` for *Maggi*, *Amul Taaza Milk*, and *Parle-G Gold 250g*.
   - Suppose *Parle-G Gold 250g* is out of stock (`stock_qty = 0`).
   - Mithu calls `suggest_substitutes` → backend returns *Britannia Marie Gold 250g* (in stock, ₹30) and *Parle-G Original 200g* (in stock, ₹20).
4. **Draft Bill & Confirmation Gate (Billing MCP)**:
   - Mithu calls `create_draft_bill` for the available items (2 Maggi + 1 Milk) and clearly asks the customer:
     - Whether they want *Britannia Marie Gold 250g* or *Parle-G Original 200g* instead of *Parle-G Gold 250g*.
     - Explicit confirmation to place the order.
   - **No stock is deducted yet**, and **no bill is finalized yet**.
5. **Customer Confirms**:
   - Customer replies: *"Haan Britannia Marie Gold daal do aur pack kar do."*
   - Mithu calls `calculate_order_totals` with the confirmed items, then calls `finalize_order_and_bill` (with `confirmed: true` and an `idempotencyKey`).
6. **Atomic Transaction & Real-Time Broadcast**:
   - Inside a single PostgreSQL transaction:
     - Checks `idempotency_keys` to prevent duplicate execution.
     - Locks product rows (`SELECT ... FOR UPDATE`), verifies sufficient stock, deducts `stock_qty`, and inserts `inventory_movements`.
     - Updates `orders` (`status = 'confirmed'`) and creates `bills`.
     - Records `audit_logs` and checks if any product crossed `low_stock_threshold`.
   - Backend emits Socket.IO events to `store:<storeId>`:
     - `order:confirmed`, `bill:created`, `inventory:updated`, and (if threshold crossed) `inventory:low_stock`.
   - Supplier MCP can automatically prepare a reorder suggestion if low-stock items are detected.

---

## 4. Central Configuration & URL Management

- **Zero hardcoded URLs** in components, hooks, or services.
- Frontend reads a single `VITE_API_BASE_URL` in `apps/web/src/config/env.ts`:
  - `apiUrl(path)` derives `${VITE_API_BASE_URL}/api/v1${path}` (works seamlessly with relative `/api/v1/...` when proxied).
  - `socketUrl()` derives `VITE_API_BASE_URL || window.location.origin`.
- `apps/web/vite.config.ts` proxies `/api` and `/socket.io` to `VITE_DEV_PROXY_TARGET` (default `http://127.0.0.1:3001`) in one place.
- Backend `apps/api/src/config/env.ts` validates all secrets (`DATABASE_URL`, `GEMINI_API_KEY`, `API_INTERNAL_ORIGIN`) via Zod at startup.
- MCP endpoints are relative to `API_INTERNAL_ORIGIN` (`/mcp/inventory`, `/mcp/billing`, `/mcp/memory`, `/mcp/supplier`).
