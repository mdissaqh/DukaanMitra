import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

export const stores = pgTable(
  'stores',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    ownerName: text('owner_name').notNull(),
    phone: text('phone').notNull(),
    address: text('address'),
    gstin: text('gstin'),
    mithuMode: text('mithu_mode').notNull().default('charming'), // 'charming' | 'friendly' | 'professional'
    reorderAutomationMode: text('reorder_automation_mode').notNull().default('require_approval'), // 'auto_create_po' | 'require_approval' | 'auto_send'
    autoReceiveOnApproval: boolean('auto_receive_on_approval').notNull().default(true),
    lowStockThreshold: integer('low_stock_threshold').notNull().default(10),
    defaultTaxRateBps: integer('default_tax_rate_bps').notNull().default(0),
    defaultDiscountBps: integer('default_discount_bps').notNull().default(0),
    nearExpiryOffersEnabled: boolean('near_expiry_offers_enabled').notNull().default(true),
    nearExpiryWindowDays: integer('near_expiry_window_days').notNull().default(10),
    nearExpiryMinCartPaise: integer('near_expiry_min_cart_paise').notNull().default(20000),
    nearExpiryDefaultDiscountPct: integer('near_expiry_default_discount_pct').notNull().default(20),
    slowMovingOffersEnabled: boolean('slow_moving_offers_enabled').notNull().default(true),
    slowMovingWindowDays: integer('slow_moving_window_days').notNull().default(30),
    slowMovingMaxUnitsSold: integer('slow_moving_max_units_sold').notNull().default(3),
    slowMovingMinStock: integer('slow_moving_min_stock').notNull().default(15),
    slowMovingDefaultDiscountPct: integer('slow_moving_default_discount_pct').notNull().default(20),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('stores_slug_uidx').on(table.slug)],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    passwordHash: text('password_hash').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('users_email_uidx').on(table.email),
    index('users_store_id_idx').on(table.storeId),
  ],
);

export const userRoles = pgTable(
  'user_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'owner' | 'manager' | 'staff'
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_roles_store_user_uidx').on(table.storeId, table.userId),
    index('user_roles_user_id_idx').on(table.userId),
  ],
);
