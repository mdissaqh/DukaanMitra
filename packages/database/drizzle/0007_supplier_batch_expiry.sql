-- Supplier-provided batch & expiry tracking on PO items and inventory batches
ALTER TABLE "purchase_order_items"
  ADD COLUMN IF NOT EXISTS "supplier_batches_json" jsonb DEFAULT '[]'::jsonb NOT NULL;

ALTER TABLE "inventory_batches"
  ADD COLUMN IF NOT EXISTS "supplier_id" uuid REFERENCES "suppliers"("id") ON DELETE SET NULL;

ALTER TABLE "inventory_batches"
  ADD COLUMN IF NOT EXISTS "purchase_order_id" uuid REFERENCES "purchase_orders"("id") ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "inventory_batches_po_idx" ON "inventory_batches" ("purchase_order_id");
