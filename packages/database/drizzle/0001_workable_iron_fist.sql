ALTER TABLE "stores" ADD COLUMN "reorder_automation_mode" text DEFAULT 'require_approval' NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN "target_stock_qty" integer DEFAULT 25 NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN "auto_reorder_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "barcode" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_source" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_attribution" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "detected_language" text DEFAULT 'english' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "metadata_json" jsonb;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "trigger_source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "workflow_trace_json" jsonb;