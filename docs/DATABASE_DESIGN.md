# PostgreSQL Database Design — DukaanMitra

All business state lives in PostgreSQL and is accessed exclusively from `apps/api` via **Drizzle ORM** with SQL migrations.

## Design Principles

1. **Multi-Store Isolation**: Every domain table carries a non-null `store_id` foreign key (`stores.id`) and all queries/mutations scope by `store_id`.
2. **Deterministic Integer Money (`*_paise`)**: All monetary amounts are stored as integers in **paise** (1 INR = 100 paise) and tax rates in **basis points** (`gst_rate_bps`, e.g., `500` = 5.00%). Zero floating-point arithmetic.
3. **ACID Inventory & Billing**: Order finalization locks product rows (`FOR UPDATE`), verifies stock, deducts quantities, writes `inventory_movements`, updates `orders`, and inserts `bills` in one transaction.
4. **Idempotency**: `idempotency_keys` + unique constraints on `(store_id, idempotency_key)` prevent double-charging or double-deducting stock on retries.
5. **Auditability**: Every critical mutation writes to `audit_logs`.

---

## Entity-Relationship Overview

```mermaid
erDiagram
    stores ||--o{ products : owns
    stores ||--o{ customers : serves
    stores ||--o{ conversations : hosts
    stores ||--o{ orders : processes
    stores ||--o{ suppliers : buys_from
    stores ||--o{ audit_logs : records

    products ||--o{ product_substitutions : has_substitute
    products ||--o{ order_items : included_in
    products ||--o{ inventory_movements : tracks

    customers ||--o{ customer_memories : has
    customers ||--o{ conversations : participates
    customers ||--o{ orders : places

    conversations ||--o{ messages : contains
    orders ||--o{ order_items : contains
    orders ||--|| bills : generates
    suppliers ||--o{ supplier_reorders : receives
```

---

## Table Specifications

### 1. `stores`
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `uuid` | PK, default `gen_random_uuid()` |
| `slug` | `text` | Unique, not null |
| `name` | `text` | Not null |
| `owner_name` | `text` | Not null |
| `phone` | `text` | Not null |
| `address` | `text` | Nullable |
| `gstin` | `text` | Nullable |
| `mithu_mode` | `text` | `'charming' \| 'friendly' \| 'professional'`, default `'charming'` |
| `created_at` | `timestamptz` | Not null, default `now()` |
| `updated_at` | `timestamptz` | Not null, default `now()` |

### 2. `products`
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `uuid` | PK |
| `store_id` | `uuid` | FK → `stores.id`, not null |
| `sku` | `text` | Not null; unique `(store_id, sku)` |
| `name` | `text` | Not null |
| `hindi_aliases` | `text[]` | Not null, default `'{}'` (e.g., `['doodh', 'milk', 'taaza']`) |
| `category` | `text` | Not null |
| `brand` | `text` | Nullable |
| `unit` | `text` | Not null (e.g., `'pack'`, `'litre'`, `'kg'`, `'pcs'`) |
| `pack_size` | `text` | Nullable (e.g., `'70g'`, `'500ml'`) |
| `price_paise` | `integer` | Not null, `>= 0` |
| `gst_rate_bps` | `integer` | Not null, default `0` |
| `stock_qty` | `integer` | Not null, `>= 0` |
| `low_stock_threshold` | `integer` | Not null, default `5` |
| `is_active` | `boolean` | Not null, default `true` |
| `created_at` / `updated_at` | `timestamptz` | Not null |

**Indexes**: `(store_id, category)`, `(store_id, stock_qty)`, GIN index on `hindi_aliases` (optional / Phase 1).

### 3. `product_substitutions`
- `id` (PK), `store_id` (FK), `product_id` (FK → `products.id`), `substitute_product_id` (FK → `products.id`), `priority` (`integer`), `reason` (`text`).
- Unique `(store_id, product_id, substitute_product_id)`.

### 4. `customers`
- `id` (PK), `store_id` (FK), `name` (`text`), `phone` (`text`), `nickname` (`text`), `preferred_language` (`'hinglish' | 'hindi' | 'english'`), `notes` (`text`), `total_orders` (`integer`), `total_spent_paise` (`bigint`), `last_order_at` (`timestamptz`), `created_at`, `updated_at`.
- Unique `(store_id, phone)`.

### 5. `customer_memories`
- `id` (PK), `store_id` (FK), `customer_id` (FK → `customers.id`), `memory_type` (`'preference' | 'usual_item' | 'dietary' | 'feedback' | 'fact'`), `key` (`text`), `value` (`text`), `confidence` (`real`), `source_conversation_id` (`uuid` nullable), `last_referenced_at` (`timestamptz`), `created_at`, `updated_at`.
- Index `(store_id, customer_id, memory_type)`.

### 6. `conversations` & `messages`
- `conversations`: `id` (PK), `store_id` (FK), `customer_id` (FK nullable), `channel` (`'web' | 'whatsapp_sim'`), `personality_mode` (`text`), `status` (`'active' | 'closed'`), `created_at`, `updated_at`.
- `messages`: `id` (PK), `store_id` (FK), `conversation_id` (FK → `conversations.id`), `role` (`'customer' | 'assistant' | 'system'`), `content` (`text`), `tool_calls_json` (`jsonb`), `pending_confirmation_json` (`jsonb`), `created_at`.
- Index `(conversation_id, created_at)`.

### 7. `orders`, `order_items`, `bills`
- `orders`: `id` (PK), `store_id` (FK), `customer_id` (FK nullable), `conversation_id` (FK nullable), `order_number` (`text`), `status` (`'draft' | 'awaiting_confirmation' | 'confirmed' | 'fulfilled' | 'cancelled'`), `subtotal_paise` (`integer`), `tax_paise` (`integer`), `discount_paise` (`integer`), `total_paise` (`integer`), `idempotency_key` (`text`), `confirmed_at` (`timestamptz`), `created_at`, `updated_at`.
  - Unique `(store_id, order_number)`, unique `(store_id, idempotency_key)`.
- `order_items`: `id` (PK), `store_id` (FK), `order_id` (FK → `orders.id`), `product_id` (FK → `products.id`), `product_name_snapshot` (`text`), `quantity` (`integer > 0`), `unit_price_paise` (`integer`), `gst_rate_bps` (`integer`), `line_total_paise` (`integer`), `was_substituted_from_id` (FK → `products.id` nullable).
- `bills`: `id` (PK), `store_id` (FK), `order_id` (FK → `orders.id` unique), `bill_number` (`text`), `subtotal_paise` (`integer`), `tax_paise` (`integer`), `discount_paise` (`integer`), `total_paise` (`integer`), `payment_status` (`'unpaid' | 'paid' | 'udhaar'`), `payment_method` (`'cash' | 'upi' | 'udhaar' | null`), `issued_at` (`timestamptz`), `created_at`.

### 8. `suppliers` & `supplier_reorders`
- `suppliers`: `id` (PK), `store_id` (FK), `name`, `contact_name`, `phone`, `whatsapp_number`, `categories` (`text[]`), `lead_time_days` (`integer`), `created_at`, `updated_at`.
- `supplier_reorders`: `id` (PK), `store_id` (FK), `supplier_id` (FK → `suppliers.id`), `status` (`'suggested' | 'drafted' | 'sent' | 'received' | 'cancelled'`), `items_json` (`jsonb`), `draft_message` (`text`), `estimated_cost_paise` (`integer`), `idempotency_key` (`text`), `created_at`, `updated_at`.

### 9. `inventory_movements`, `audit_logs`, `idempotency_keys`
- `inventory_movements`: `id` (PK), `store_id` (FK), `product_id` (FK → `products.id`), `delta_qty` (`integer`), `balance_after` (`integer`), `reason` (`'order_confirmed' | 'restock' | 'manual_adjustment' | 'order_cancelled'`), `reference_id` (`uuid` nullable), `created_at`.
- `audit_logs`: `id` (PK), `store_id` (FK), `actor_type` (`'owner' | 'mithu_agent' | 'mcp_tool' | 'system'`), `actor_id` (`text`), `action` (`text`), `entity_type` (`text`), `entity_id` (`text`), `metadata_json` (`jsonb`), `idempotency_key` (`text` nullable), `created_at`.
- `idempotency_keys`: `id` (PK), `store_id` (FK), `key` (`text`), `operation` (`text`), `request_hash` (`text`), `response_json` (`jsonb`), `status` (`'in_progress' | 'completed' | 'failed'`), `created_at`, `expires_at`.
  - Unique `(store_id, key, operation)`.
