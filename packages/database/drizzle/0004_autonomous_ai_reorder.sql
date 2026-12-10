ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "low_stock_threshold" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory" ALTER COLUMN "reorder_level" SET DEFAULT 10;--> statement-breakpoint
ALTER TABLE "supplier_products" ADD COLUMN IF NOT EXISTS "available_quantity" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_products" ADD COLUMN IF NOT EXISTS "max_supply_quantity" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_products" ADD COLUMN IF NOT EXISTS "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "workflow_status" text DEFAULT 'PURCHASE_ORDER_CREATED' NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "ai_communication_json" jsonb;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "approved_quantity" integer;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "rejected_quantity" integer;
