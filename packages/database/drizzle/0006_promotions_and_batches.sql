-- Store-level promotion rule defaults
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "near_expiry_offers_enabled" boolean DEFAULT true NOT NULL;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "near_expiry_window_days" integer DEFAULT 10 NOT NULL;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "near_expiry_min_cart_paise" integer DEFAULT 20000 NOT NULL;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "near_expiry_default_discount_pct" integer DEFAULT 20 NOT NULL;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "slow_moving_offers_enabled" boolean DEFAULT true NOT NULL;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "slow_moving_window_days" integer DEFAULT 30 NOT NULL;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "slow_moving_max_units_sold" integer DEFAULT 3 NOT NULL;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "slow_moving_min_stock" integer DEFAULT 15 NOT NULL;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "slow_moving_default_discount_pct" integer DEFAULT 20 NOT NULL;

-- Batch-level inventory expiry tracking
CREATE TABLE IF NOT EXISTS "inventory_batches" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "store_id" uuid NOT NULL REFERENCES "stores"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "batch_number" text,
  "quantity_received" integer NOT NULL,
  "quantity_available" integer NOT NULL,
  "received_date" date DEFAULT now() NOT NULL,
  "expiry_date" date,
  "cost_price_paise" integer,
  "status" text DEFAULT 'active' NOT NULL,
  "is_opening_stock" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "inventory_batches_qty_received_non_negative" CHECK ("quantity_received" >= 0),
  CONSTRAINT "inventory_batches_qty_available_non_negative" CHECK ("quantity_available" >= 0),
  CONSTRAINT "inventory_batches_available_lte_received" CHECK ("quantity_available" <= "quantity_received")
);

CREATE INDEX IF NOT EXISTS "inventory_batches_store_product_idx" ON "inventory_batches" ("store_id", "product_id");
CREATE INDEX IF NOT EXISTS "inventory_batches_store_expiry_idx" ON "inventory_batches" ("store_id", "expiry_date");
CREATE INDEX IF NOT EXISTS "inventory_batches_store_status_idx" ON "inventory_batches" ("store_id", "status");

-- Promotions & campaigns table
CREATE TABLE IF NOT EXISTS "promotions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "store_id" uuid NOT NULL REFERENCES "stores"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "promotion_type" text NOT NULL,
  "product_id" uuid REFERENCES "products"("id") ON DELETE CASCADE,
  "batch_id" uuid REFERENCES "inventory_batches"("id") ON DELETE CASCADE,
  "discount_type" text DEFAULT 'percentage' NOT NULL,
  "discount_value" integer NOT NULL,
  "min_cart_subtotal_paise" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "starts_at" timestamp with time zone,
  "ends_at" timestamp with time zone,
  "priority" integer DEFAULT 1 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "promotions_discount_value_positive" CHECK ("discount_value" > 0),
  CONSTRAINT "promotions_min_cart_non_negative" CHECK ("min_cart_subtotal_paise" >= 0)
);

CREATE INDEX IF NOT EXISTS "promotions_store_type_active_idx" ON "promotions" ("store_id", "promotion_type", "is_active");
CREATE INDEX IF NOT EXISTS "promotions_store_product_idx" ON "promotions" ("store_id", "product_id");

-- Order & Bill promotion / batch audit fields
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "promo_savings_paise" integer DEFAULT 0 NOT NULL;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "original_unit_price_paise" integer;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "promo_discount_paise" integer DEFAULT 0 NOT NULL;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "final_unit_price_paise" integer;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "promotion_id" uuid;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "promotion_type" text;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "batch_allocations_json" jsonb;

ALTER TABLE "bills" ADD COLUMN IF NOT EXISTS "promo_savings_paise" integer DEFAULT 0 NOT NULL;
ALTER TABLE "bill_items" ADD COLUMN IF NOT EXISTS "original_unit_price_paise" integer;
ALTER TABLE "bill_items" ADD COLUMN IF NOT EXISTS "promo_discount_paise" integer DEFAULT 0 NOT NULL;
ALTER TABLE "bill_items" ADD COLUMN IF NOT EXISTS "final_unit_price_paise" integer;
ALTER TABLE "bill_items" ADD COLUMN IF NOT EXISTS "promotion_type" text;
ALTER TABLE "bill_items" ADD COLUMN IF NOT EXISTS "batch_allocations_json" jsonb;

-- Safely backfill existing stock into opening-stock batches (expiry_date = NULL; never invent expiry dates)
INSERT INTO "inventory_batches" (
  "store_id",
  "product_id",
  "batch_number",
  "quantity_received",
  "quantity_available",
  "received_date",
  "expiry_date",
  "status",
  "is_opening_stock"
)
SELECT
  i."store_id",
  i."product_id",
  'OPENING-STOCK',
  i."quantity_on_hand",
  i."quantity_on_hand",
  CURRENT_DATE,
  NULL,
  CASE WHEN i."quantity_on_hand" > 0 THEN 'active' ELSE 'depleted' END,
  true
FROM "inventory" i
WHERE i."quantity_on_hand" > 0
  AND NOT EXISTS (
    SELECT 1 FROM "inventory_batches" b
    WHERE b."store_id" = i."store_id" AND b."product_id" = i."product_id"
  );
