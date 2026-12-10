import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  date,
  jsonb,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { stores } from './core.js';

export const productCategories = pgTable(
  'product_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('product_categories_store_slug_uidx').on(table.storeId, table.slug),
    index('product_categories_store_id_idx').on(table.storeId),
  ],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => productCategories.id, { onDelete: 'restrict' }),
    sku: text('sku').notNull(),
    barcode: text('barcode'),
    name: text('name').notNull(),
    brand: text('brand'),
    description: text('description'),
    unit: text('unit').notNull(), // 'piece' | 'packet' | 'gram' | 'kilogram' | 'millilitre' | 'litre'
    packSize: text('pack_size'),
    pricePaise: integer('price_paise').notNull(),
    gstRateBps: integer('gst_rate_bps').notNull().default(0),
    imageUrl: text('image_url'),
    imageUrls: jsonb('image_urls').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    imageSource: text('image_source'), // 'openfoodfacts' | 'pexels' | 'unsplash' | 'manual'
    imageAttribution: text('image_attribution'),
    imageUpdatedAt: timestamp('image_updated_at', { withTimezone: true }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('products_store_sku_uidx').on(table.storeId, table.sku),
    index('products_store_category_idx').on(table.storeId, table.categoryId),
    index('products_store_name_idx').on(table.storeId, table.name),
    check('products_price_non_negative', sql`${table.pricePaise} >= 0`),
    check('products_gst_range', sql`${table.gstRateBps} >= 0 AND ${table.gstRateBps} <= 10000`),
  ],
);

export const productAliases = pgTable(
  'product_aliases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
    language: text('language').notNull().default('hinglish'), // 'hinglish' | 'hindi' | 'english'
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('product_aliases_store_product_alias_uidx').on(
      table.storeId,
      table.productId,
      table.alias,
    ),
    index('product_aliases_store_alias_idx').on(table.storeId, table.alias),
  ],
);

export const productSubstitutions = pgTable(
  'product_substitutions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    substituteProductId: uuid('substitute_product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    priority: integer('priority').notNull().default(1),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('product_substitutions_pair_uidx').on(
      table.storeId,
      table.productId,
      table.substituteProductId,
    ),
    index('product_substitutions_product_idx').on(table.storeId, table.productId),
  ],
);

export const inventory = pgTable(
  'inventory',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    quantityOnHand: integer('quantity_on_hand').notNull().default(0),
    reservedQuantity: integer('reserved_quantity').notNull().default(0),
    reorderLevel: integer('reorder_level').notNull().default(10),
    targetStockQty: integer('target_stock_qty').notNull().default(25),
    reorderQuantity: integer('reorder_quantity').notNull().default(20),
    autoReorderEnabled: boolean('auto_reorder_enabled').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('inventory_store_product_uidx').on(table.storeId, table.productId),
    index('inventory_store_qty_idx').on(table.storeId, table.quantityOnHand),
    check('inventory_non_negative_qty', sql`${table.quantityOnHand} >= 0`),
    check('inventory_non_negative_reserved', sql`${table.reservedQuantity} >= 0`),
  ],
);

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    deltaQuantity: integer('delta_quantity').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    reason: text('reason').notNull(), // 'order_confirmed' | 'restock' | 'manual_adjustment' | 'order_cancelled' | 'seed'
    referenceType: text('reference_type'),
    referenceId: uuid('reference_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('inventory_movements_store_product_idx').on(table.storeId, table.productId, table.createdAt),
    check('inventory_movements_balance_non_negative', sql`${table.balanceAfter} >= 0`),
  ],
);

export const inventoryBatches = pgTable(
  'inventory_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    batchNumber: text('batch_number'),
    quantityReceived: integer('quantity_received').notNull(),
    quantityAvailable: integer('quantity_available').notNull(),
    receivedDate: date('received_date').notNull().defaultNow(),
    expiryDate: date('expiry_date'), // YYYY-MM-DD date-only; null = non-expiring or opening stock
    costPricePaise: integer('cost_price_paise'),
    supplierId: uuid('supplier_id'),
    purchaseOrderId: uuid('purchase_order_id'),
    status: text('status').notNull().default('active'), // 'active' | 'expired' | 'depleted'
    isOpeningStock: boolean('is_opening_stock').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('inventory_batches_store_product_idx').on(table.storeId, table.productId),
    index('inventory_batches_store_expiry_idx').on(table.storeId, table.expiryDate),
    index('inventory_batches_store_status_idx').on(table.storeId, table.status),
    check('inventory_batches_qty_received_non_negative', sql`${table.quantityReceived} >= 0`),
    check('inventory_batches_qty_available_non_negative', sql`${table.quantityAvailable} >= 0`),
    check(
      'inventory_batches_available_lte_received',
      sql`${table.quantityAvailable} <= ${table.quantityReceived}`,
    ),
  ],
);

export const promotions = pgTable(
  'promotions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    promotionType: text('promotion_type').notNull(), // 'near_expiry' | 'slow_moving'
    productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }),
    batchId: uuid('batch_id').references(() => inventoryBatches.id, { onDelete: 'cascade' }),
    discountType: text('discount_type').notNull().default('percentage'), // 'percentage' | 'fixed_price'
    discountValue: integer('discount_value').notNull(), // percentage (1..90) OR promotional unit price in paise
    minCartSubtotalPaise: integer('min_cart_subtotal_paise').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    priority: integer('priority').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('promotions_store_type_active_idx').on(table.storeId, table.promotionType, table.isActive),
    index('promotions_store_product_idx').on(table.storeId, table.productId),
    check('promotions_discount_value_positive', sql`${table.discountValue} > 0`),
    check('promotions_min_cart_non_negative', sql`${table.minCartSubtotalPaise} >= 0`),
  ],
);
