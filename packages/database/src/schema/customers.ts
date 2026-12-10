import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  real,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { stores } from './core.js';
import { products } from './catalog.js';

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    nickname: text('nickname'),
    preferredLanguage: text('preferred_language').notNull().default('hinglish'),
    notes: text('notes'),
    totalOrders: integer('total_orders').notNull().default(0),
    totalSpentPaise: bigint('total_spent_paise', { mode: 'number' }).notNull().default(0),
    lastOrderAt: timestamp('last_order_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('customers_store_phone_uidx').on(table.storeId, table.phone),
    index('customers_store_name_idx').on(table.storeId, table.name),
  ],
);

export const customerPreferences = pgTable(
  'customer_preferences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    preferenceType: text('preference_type').notNull(), // 'usual_item' | 'brand' | 'dietary' | 'delivery' | 'communication'
    key: text('key').notNull(),
    value: text('value').notNull(),
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
    confidence: real('confidence').notNull().default(1.0),
    lastReferencedAt: timestamp('last_referenced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('customer_preferences_unique_key_uidx').on(
      table.storeId,
      table.customerId,
      table.preferenceType,
      table.key,
    ),
    index('customer_preferences_customer_idx').on(table.storeId, table.customerId),
  ],
);

export const customerPurchaseHistory = pgTable(
  'customer_purchase_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    purchaseCount: integer('purchase_count').notNull().default(1),
    lastQuantity: integer('last_quantity').notNull().default(1),
    lastUnitPricePaise: integer('last_unit_price_paise').notNull(),
    lastPurchasedAt: timestamp('last_purchased_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('customer_purchase_history_customer_product_uidx').on(
      table.storeId,
      table.customerId,
      table.productId,
    ),
    index('customer_purchase_history_last_purchased_idx').on(
      table.storeId,
      table.customerId,
      table.lastPurchasedAt,
    ),
  ],
);
