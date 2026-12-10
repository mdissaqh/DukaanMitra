# MCP Server Contracts — DukaanMitra (Implemented)

DukaanMitra implements **four logically isolated MCP servers** using `@modelcontextprotocol/sdk` (`v1.32.2`, `McpServer` + `StreamableHTTPServerTransport`), mounted under the same Fastify backend origin and protected by an internal secret header (`x-mcp-internal-secret`) so browsers cannot directly invoke privileged MCP endpoints.

The backend's `McpClientManager` connects to all four endpoints via `StreamableHTTPClientTransport` (`Client`), discovers all **28 tools** programmatically, and routes tool calls through `McpObservabilityService`.

| MCP Server | Endpoint | Server Name | Tool Count |
| :--- | :--- | :--- | :---: |
| **Inventory MCP** | `/mcp/inventory` | `dukaanmitra-inventory-mcp` | 7 |
| **Billing MCP** | `/mcp/billing` | `dukaanmitra-billing-mcp` | 6 |
| **Customer Memory MCP** | `/mcp/customers` | `dukaanmitra-customers-mcp` | 7 |
| **Supplier Communication MCP** | `/mcp/suppliers` | `dukaanmitra-suppliers-mcp` | 8 |

---

## 1. Inventory MCP Server (`/mcp/inventory`)

1. **`search_products`** — `{ storeId, query, limit? }` → `{ products[] }`: Searches name, brand, SKU, category, and Hindi/Hinglish aliases with typo tolerance.
2. **`get_product_details`** — `{ storeId, productId?, sku? }` → `{ product }`: Full product pricing, GST rate, aliases, and inventory levels.
3. **`check_stock`** — `{ storeId, items: [{ productId, requestedQty }] }` → `{ items[] }`: Distinguishes `available`, `partially_available`, and `unavailable`.
4. **`list_low_stock_products`** — `{ storeId }` → `{ items[] }`: Active products at or below `reorder_level`.
5. **`find_substitutes`** — `{ storeId, productId, requestedQty? }` → `{ originalProduct, substitutes[] }`: Returns configured substitutes + in-stock category alternatives with pack size and price difference.
6. **`adjust_inventory`** — `{ storeId, productId, deltaQuantity, reason, actorId, actorRole }` → `{ previousQty, newQty, crossedLowStock }`: Role-checked, transactional adjustment with `inventory_movements` and `audit_logs`.
7. **`get_inventory_summary`** — `{ storeId }` → `{ summary }`: Total SKUs, total units, low-stock count, out-of-stock count, and total valuation in paise.

---

## 2. Billing MCP Server (`/mcp/billing`)

1. **`calculate_bill_preview`** — `{ storeId, items, discountPaise? }` → `{ subtotalPaise, taxPaise, discountPaise, totalPaise, items[] }`: Deterministic integer-paise calculation from PostgreSQL prices.
2. **`create_draft_order`** — `{ storeId, customerId?, conversationId?, items, discountPaise?, idempotencyKey? }` → `{ orderId, orderNumber, status, ... }`: Creates a `draft` order without deducting stock.
3. **`finalize_checkout`** — `{ storeId, orderId?, customerId?, items?, paymentMethod?, customerConfirmed, idempotencyKey }` → `{ orderId, orderNumber, billId, billNumber, totalPaise, status, paymentStatus }`: Single PostgreSQL transaction with `FOR UPDATE` inventory locking, idempotency protection, bill creation, customer purchase history update, audit log, outbox event, and Socket.IO broadcasts.
4. **`get_bill`** — `{ storeId, billId?, billNumber?, orderId? }` → `{ bill, items[] }`.
5. **`get_order_details`** — `{ storeId, orderId?, orderNumber? }` → `{ order, items[] }`.
6. **`void_bill`** — `{ storeId, billId, reason, restoreStock, actorId, actorRole }` → `{ billId, status, stockRestored }`: Owner/manager only; voids bill, cancels order, and optionally restores stock.

---

## 3. Customer Memory MCP Server (`/mcp/customers`)

1. **`search_customers`** — `{ storeId, query, limit? }` → `{ customers[] }`: Matches name, nickname, or phone within `storeId`.
2. **`get_customer_profile`** — `{ storeId, customerId }` → `{ customer }`.
3. **`get_purchase_history`** — `{ storeId, customerId, limit? }` → `{ history[] }`: Full purchase history with dates and prices.
4. **`get_recent_purchases`** — `{ storeId, customerId, limit? }` → `{ items[] }`: Frequent/recent purchases joined with live stock.
5. **`get_customer_preferences`** — `{ storeId, customerId }` → `{ preferences[] }`.
6. **`update_customer_preference`** — `{ storeId, customerId, preferenceType, key, value, productId?, confidence? }` → `{ preference }`.
7. **`get_last_purchased_product`** — `{ storeId, customerId, query }` → `{ found, bestMatch, allMatches }`: Resolves vague references like *"woh wala biscuit jo pichli baar liya tha"*.

---

## 4. Supplier Communication MCP Server (`/mcp/suppliers`)

1. **`list_suppliers`** — `{ storeId }` → `{ suppliers[] }`.
2. **`get_supplier_details`** — `{ storeId, supplierId }` → `{ supplier }`.
3. **`get_supplier_products`** — `{ storeId, supplierId }` → `{ products[] }`.
4. **`get_supplier_stock_requirements`** — `{ storeId, supplierId? }` → `{ requirements[] }`: Low-stock items matched to preferred suppliers with suggested reorder quantities.
5. **`draft_reorder_message`** — `{ storeId, supplierId, items, language? }` → `{ supplierId, supplierName, whatsappNumber, language, draftBody, mode: 'draft_only' }`: Generates Hinglish or English WhatsApp-ready reorder drafts without sending externally.
6. **`create_purchase_order_draft`** — `{ storeId, supplierId, items, language?, idempotencyKey? }` → `{ purchaseOrderId, poNumber, status, estimatedTotalPaise, draftMessage }`.
7. **`get_purchase_order`** — `{ storeId, purchaseOrderId?, poNumber? }` → `{ purchaseOrder, messages[] }`.
8. **`mark_reorder_sent`** — `{ storeId, purchaseOrderId, confirmedByUser, actorId }` → `{ purchaseOrderId, poNumber, status, sentAt, deliveryAdapter }`: Requires `confirmedByUser: true` and uses the local simulated/copy adapter.
