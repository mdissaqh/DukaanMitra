# DukaanMitra — MCP Inspector & In-App Activity Inspector Guide

DukaanMitra exposes **four isolated Model Context Protocol (MCP) servers** over **Streamable HTTP** inside the Fastify backend (`apps/api`) on `http://127.0.0.1:3001`:

| Server Name | Purpose | Transport | Endpoint URL | Auth Header |
|---|---|---|---|---|
| `dukaanmitra-inventory-mcp` | Product search, stock checks, substitutes, batches & movements | Streamable HTTP | `http://127.0.0.1:3001/mcp/inventory` | `x-mcp-internal-secret` |
| `dukaanmitra-billing-mcp` | Cart state, bill previews, draft orders, atomic checkout & voiding | Streamable HTTP | `http://127.0.0.1:3001/mcp/billing` | `x-mcp-internal-secret` |
| `dukaanmitra-customers-mcp` | Customer lookup, purchase history, preferences & memory | Streamable HTTP | `http://127.0.0.1:3001/mcp/customers` | `x-mcp-internal-secret` |
| `dukaanmitra-suppliers-mcp` | Suppliers, PO drafts, reorder messages & approval workflows | Streamable HTTP | `http://127.0.0.1:3001/mcp/suppliers` | `x-mcp-internal-secret` |

---

## A. Running the Official MCP Inspector (`@modelcontextprotocol/inspector`)

1. **Ensure the DukaanMitra backend is already running** in your main dev terminal (`pnpm dev` or `pnpm --filter "@dukaanmitra/api" dev`), listening on `http://127.0.0.1:3001`.
2. **Open a separate PowerShell terminal** in the DukaanMitra project root and run:

```powershell
cd "C:\Users\Mohammed issaqh\Coding\Hackathon\DukaanMitra"
npx @modelcontextprotocol/inspector
```

3. **Keep that terminal running** while debugging. The Inspector starts:
   - Local Web UI on **`http://localhost:6274`** (it prints a local URL with a session auth token — open that exact printed URL in your browser).
   - Local MCP Proxy on **`http://127.0.0.1:6277`**.
4. **To stop the Inspector:** press `Ctrl + C` in the Inspector terminal.
5. **To reconnect after restarting the API:** click **Disconnect** and **Connect** in the Inspector UI (or refresh the Inspector tab) so a fresh Streamable HTTP `mcp-session-id` is initialized.

> **Security note:** Never expose `/mcp/*` endpoints or the Inspector publicly, and never commit `SESSION_SECRET` or `GEMINI_API_KEY` into documentation or screenshots.

---

## B. Connecting Each of the Four MCP Servers

All four servers use **Streamable HTTP** (`StreamableHTTPServerTransport`) and require the internal header:
- **Header Name:** `x-mcp-internal-secret`
- **Header Value:** the `SESSION_SECRET` value from your local `.env` file.

### 1. Inventory MCP (`dukaanmitra-inventory-mcp`)
1. **Transport:** `Streamable HTTP`
2. **URL:** `http://127.0.0.1:3001/mcp/inventory`
3. **Custom Header:** `x-mcp-internal-secret: <SESSION_SECRET>`
4. Click **Connect**, then go to **Tools → List Tools** (10 tools: `search_products`, `get_product_details`, `check_stock`, `list_low_stock_products`, `find_substitutes`, `adjust_inventory`, `get_inventory_summary`, `get_inventory_by_product_id`, `receive_purchase_order_items`, `get_inventory_movements`).
5. **First safe read-only tool to run:** `get_inventory_summary` with `{ "storeId": "<store-uuid>" }`.
   - Expected response: JSON containing `summary` (`totalSkus`, `totalUnits`, `lowStockCount`, `outOfStockCount`, `totalValuationPaise`).

### 2. Billing MCP (`dukaanmitra-billing-mcp`)
1. **Transport:** `Streamable HTTP`
2. **URL:** `http://127.0.0.1:3001/mcp/billing`
3. **Custom Header:** `x-mcp-internal-secret: <SESSION_SECRET>`
4. Click **Connect**, then **List Tools** (8 tools: `calculate_bill_preview`, `create_draft_order`, `finalize_checkout`, `get_bill`, `get_order_details`, `void_bill`, `get_cart`, `update_cart_item`).
5. **First safe read-only tool to run:** `get_cart` with `{ "storeId": "<store-uuid>", "conversationId": "<conversation-uuid>" }`.
   - Expected response: JSON `cart` object with `items`, `subtotalPaise`, `taxPaise`, `promoSavingsPaise`, `totalPaise`, and `promotions`.

### 3. Customer Memory MCP (`dukaanmitra-customers-mcp`)
1. **Transport:** `Streamable HTTP`
2. **URL:** `http://127.0.0.1:3001/mcp/customers`
3. **Custom Header:** `x-mcp-internal-secret: <SESSION_SECRET>`
4. Click **Connect**, then **List Tools** (9 tools: `search_customers`, `get_customer_profile`, `get_purchase_history`, `get_recent_purchases`, `get_customer_preferences`, `update_customer_preference`, `get_last_purchased_product`, `get_repeat_order_suggestion`, `get_customer_memory_summary`).
5. **First safe read-only tool to run:** `search_customers` with `{ "storeId": "<store-uuid>", "query": "Aarav" }`.
   - Expected response: JSON `customers` array with matching customer profile records.

### 4. Supplier MCP (`dukaanmitra-suppliers-mcp`)
1. **Transport:** `Streamable HTTP`
2. **URL:** `http://127.0.0.1:3001/mcp/suppliers`
3. **Custom Header:** `x-mcp-internal-secret: <SESSION_SECRET>`
4. Click **Connect**, then **List Tools** (11 tools: `list_suppliers`, `get_supplier_details`, `get_supplier_products`, `get_supplier_stock_requirements`, `draft_reorder_message`, `create_purchase_order_draft`, `get_purchase_order`, `mark_reorder_sent`, `approve_purchase_order`, `mark_goods_received`, `list_supplier_purchase_orders`).
5. **First safe read-only tool to run:** `list_suppliers` with `{ "storeId": "<store-uuid>" }`.
   - Expected response: JSON `suppliers` array listing active wholesale suppliers.

---

## C. Inspecting Live MCP Activity Inside DukaanMitra

The in-app **MCP Activity Inspector** is built for live customer/judge visibility on `/assistant`:

1. Open `http://localhost:5173/assistant` (on mobile, tap the **Order & MCP** tab).
2. In the right-hand column, scroll just below **Shared Cart** to locate **MCP Activity Inspector**.
3. Send a message to Mithu (e.g. `"Give me 2 Maggi packets"`).
4. Watch real-time tool calls stream via Socket.IO (`agent:tool:start` and `agent:tool:result`) with:
   - Server badge (`Customer Memory MCP`, `Inventory MCP`, `Billing MCP`, `Supplier MCP`)
   - Tool name, timestamp, and duration (`ms`)
   - Status (`Executing`, green check `Completed`, or red `Failed` with error message)
5. Click **Inspect I/O** on any tool call to expand its sanitized **Input Arguments** and **Tool Output** JSON.
6. Refreshing the page automatically restores persisted historical MCP tool logs from `GET /api/v1/activity/mcp`.

---

## D. Troubleshooting

| Issue | Cause & Fix |
|---|---|
| **Connection refused (`ECONNREFUSED 127.0.0.1:3001`)** | The API server is not running. Start it with `pnpm --filter "@dukaanmitra/api" dev`. |
| **`403 Forbidden: Direct external access to MCP endpoints is not permitted`** | Missing or wrong `x-mcp-internal-secret` header. Copy `SESSION_SECRET` from `.env` into Inspector's Custom Headers. |
| **Incorrect MCP endpoint (`404 Not Found`)** | Use the exact paths: `/mcp/inventory`, `/mcp/billing`, `/mcp/customers`, or `/mcp/suppliers` (not `/api/v1/mcp/...`). |
| **Wrong transport (`400 Missing or invalid mcp-session-id`)** | Select **Streamable HTTP** in Inspector, not `stdio` or legacy `SSE`. |
| **Missing tools / stale schema** | Ensure `@dukaanmitra/shared` is built (`pnpm --filter "@dukaanmitra/shared" build`) and restart the API. |
| **ESM / module error (`does not provide an export named ...`)** | Run `pnpm --filter "@dukaanmitra/shared" build` so `packages/shared/dist/` matches `src/`. |
| **Socket.IO not streaming live calls** | Check the **Realtime Live** indicator in the top bar; refresh or reconnect to re-join the conversation room. |
| **Inspector browser page not loading** | Open the exact `http://localhost:6274/?MCP_PROXY_AUTH_TOKEN=...` URL printed in the Inspector terminal. |
