import {
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { stores } from './core.js';
import { customers } from './customers.js';
import { products } from './catalog.js';

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    channel: text('channel').notNull().default('whatsapp_sim'), // 'web' | 'whatsapp_sim'
    personalityMode: text('personality_mode').notNull().default('charming'),
    detectedLanguage: text('detected_language').notNull().default('english'),
    status: text('status').notNull().default('active'), // 'active' | 'closed'
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('conversations_store_customer_idx').on(table.storeId, table.customerId)],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'customer' | 'assistant' | 'system'
    content: text('content').notNull(),
    toolCallsJson: jsonb('tool_calls_json'),
    pendingConfirmationJson: jsonb('pending_confirmation_json'),
    metadataJson: jsonb('metadata_json'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('messages_conversation_created_idx').on(table.conversationId, table.createdAt)],
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    orderNumber: text('order_number').notNull(),
    status: text('status').notNull().default('draft'), // 'draft' | 'awaiting_confirmation' | 'confirmed' | 'fulfilled' | 'cancelled'
    subtotalPaise: integer('subtotal_paise').notNull().default(0),
    taxPaise: integer('tax_paise').notNull().default(0),
    discountPaise: integer('discount_paise').notNull().default(0),
    promoSavingsPaise: integer('promo_savings_paise').notNull().default(0),
    totalPaise: integer('total_paise').notNull().default(0),
    idempotencyKey: text('idempotency_key').notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('orders_store_number_uidx').on(table.storeId, table.orderNumber),
    uniqueIndex('orders_store_idempotency_uidx').on(table.storeId, table.idempotencyKey),
    index('orders_store_status_idx').on(table.storeId, table.status, table.createdAt),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    unitSnapshot: text('unit_snapshot').notNull(),
    quantity: integer('quantity').notNull(),
    unitPricePaise: integer('unit_price_paise').notNull(),
    originalUnitPricePaise: integer('original_unit_price_paise'),
    promoDiscountPaise: integer('promo_discount_paise').notNull().default(0),
    finalUnitPricePaise: integer('final_unit_price_paise'),
    promotionId: uuid('promotion_id'),
    promotionType: text('promotion_type'),
    batchAllocationsJson: jsonb('batch_allocations_json'),
    gstRateBps: integer('gst_rate_bps').notNull().default(0),
    taxPaise: integer('tax_paise').notNull().default(0),
    lineTotalPaise: integer('line_total_paise').notNull(),
    wasSubstitutedFromId: uuid('was_substituted_from_id').references(() => products.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('order_items_order_id_idx').on(table.orderId),
    check('order_items_qty_positive', sql`${table.quantity} > 0`),
  ],
);

export const bills = pgTable(
  'bills',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    billNumber: text('bill_number').notNull(),
    subtotalPaise: integer('subtotal_paise').notNull(),
    taxPaise: integer('tax_paise').notNull(),
    discountPaise: integer('discount_paise').notNull().default(0),
    promoSavingsPaise: integer('promo_savings_paise').notNull().default(0),
    totalPaise: integer('total_paise').notNull(),
    paymentStatus: text('payment_status').notNull().default('unpaid'), // 'unpaid' | 'paid' | 'udhaar'
    paymentMethod: text('payment_method'), // 'cash' | 'upi' | 'udhaar' | null
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bills_order_id_uidx').on(table.orderId),
    uniqueIndex('bills_store_number_uidx').on(table.storeId, table.billNumber),
    index('bills_store_issued_idx').on(table.storeId, table.issuedAt),
  ],
);

export const billItems = pgTable(
  'bill_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    billId: uuid('bill_id')
      .notNull()
      .references(() => bills.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    productName: text('product_name').notNull(),
    unit: text('unit').notNull(),
    quantity: integer('quantity').notNull(),
    unitPricePaise: integer('unit_price_paise').notNull(),
    originalUnitPricePaise: integer('original_unit_price_paise'),
    promoDiscountPaise: integer('promo_discount_paise').notNull().default(0),
    finalUnitPricePaise: integer('final_unit_price_paise'),
    promotionType: text('promotion_type'),
    batchAllocationsJson: jsonb('batch_allocations_json'),
    gstRateBps: integer('gst_rate_bps').notNull().default(0),
    taxPaise: integer('tax_paise').notNull().default(0),
    lineTotalPaise: integer('line_total_paise').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('bill_items_bill_id_idx').on(table.billId)],
);
