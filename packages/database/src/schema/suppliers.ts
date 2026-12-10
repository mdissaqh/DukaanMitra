import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { stores } from './core.js';
import { products } from './catalog.js';

export const suppliers = pgTable(
  'suppliers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    contactName: text('contact_name').notNull(),
    phone: text('phone').notNull(),
    whatsappNumber: text('whatsapp_number').notNull(),
    leadTimeDays: integer('lead_time_days').notNull().default(1),
    notes: text('notes'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('suppliers_store_phone_uidx').on(table.storeId, table.phone),
    index('suppliers_store_id_idx').on(table.storeId),
  ],
);

export const supplierProducts = pgTable(
  'supplier_products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    costPricePaise: integer('cost_price_paise').notNull(),
    minOrderQty: integer('min_order_qty').notNull().default(1),
    availableQuantity: integer('available_quantity').notNull().default(100),
    maxSupplyQuantity: integer('max_supply_quantity').notNull().default(100),
    isActive: boolean('is_active').notNull().default(true),
    isPreferred: boolean('is_preferred').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('supplier_products_pair_uidx').on(table.storeId, table.supplierId, table.productId),
    index('supplier_products_product_idx').on(table.storeId, table.productId),
  ],
);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'restrict' }),
    poNumber: text('po_number').notNull(),
    status: text('status').notNull().default('suggested'), // 'LOW_STOCK_DETECTED' | 'REORDER_TRIGGERED' | 'PURCHASE_ORDER_CREATED' | 'AWAITING_SUPPLIER_APPROVAL' | 'SENT_TO_SUPPLIER' | 'SUPPLIER_ACKNOWLEDGED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'FAILED' | 'drafted' | 'sent'
    triggerSource: text('trigger_source').notNull().default('manual'), // 'auto_low_stock' | 'manual' | 'mcp_agent'
    workflowStatus: text('workflow_status').notNull().default('PURCHASE_ORDER_CREATED'),
    approvalStatus: text('approval_status'), // 'APPROVED' | 'PARTIALLY_APPROVED' | 'REJECTED'
    approvalReason: text('approval_reason'),
    notificationDismissedAt: timestamp('notification_dismissed_at', { withTimezone: true }),
    currentStockSnapshot: integer('current_stock_snapshot'),
    thresholdSnapshot: integer('threshold_snapshot'),
    workflowTraceJson: jsonb('workflow_trace_json'),
    aiCommunicationJson: jsonb('ai_communication_json'),
    itemsJson: jsonb('items_json').notNull(),
    approvedQuantity: integer('approved_quantity'),
    rejectedQuantity: integer('rejected_quantity'),
    estimatedTotalPaise: integer('estimated_total_paise').notNull().default(0),
    idempotencyKey: text('idempotency_key').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('purchase_orders_store_number_uidx').on(table.storeId, table.poNumber),
    uniqueIndex('purchase_orders_store_idem_uidx').on(table.storeId, table.idempotencyKey),
    index('purchase_orders_store_status_idx').on(table.storeId, table.status),
  ],
);

export const purchaseOrderItems = pgTable(
  'purchase_order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    purchaseOrderId: uuid('purchase_order_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    skuSnapshot: text('sku_snapshot').notNull(),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    unitSnapshot: text('unit_snapshot').notNull(),
    requestedQuantity: integer('requested_quantity').notNull(),
    approvedQuantity: integer('approved_quantity').notNull().default(0),
    receivedQuantity: integer('received_quantity').notNull().default(0),
    unitCostPaise: integer('unit_cost_paise').notNull().default(0),
    supplierBatchesJson: jsonb('supplier_batches_json')
      .$type<Array<{ batchNumber: string; quantity: number; expiryDate: string | null }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'APPROVED' | 'PARTIALLY_APPROVED' | 'UNAVAILABLE' | 'RECEIVED'
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('po_items_po_product_uidx').on(table.purchaseOrderId, table.productId),
    index('po_items_store_po_idx').on(table.storeId, table.purchaseOrderId),
  ],
);

export const supplierMessages = pgTable(
  'supplier_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'cascade' }),
    purchaseOrderId: uuid('purchase_order_id').references(() => purchaseOrders.id, {
      onDelete: 'set null',
    }),
    language: text('language').notNull().default('hinglish'),
    draftBody: text('draft_body').notNull(),
    status: text('status').notNull().default('draft'), // 'draft' | 'approved' | 'sent'
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('supplier_messages_store_supplier_idx').on(table.storeId, table.supplierId)],
);

export const lowStockAlerts = pgTable(
  'low_stock_alerts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    currentQty: integer('current_qty').notNull(),
    reorderLevel: integer('reorder_level').notNull(),
    status: text('status').notNull().default('open'), // 'open' | 'acknowledged' | 'resolved'
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('low_stock_alerts_store_status_idx').on(table.storeId, table.status, table.createdAt),
  ],
);
