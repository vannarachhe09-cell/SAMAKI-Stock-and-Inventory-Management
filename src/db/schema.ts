import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  photoUrl: text('photo_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const workspaceAuth = pgTable('workspace_auth', {
  id: integer('id').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  passwordHash: text('password_hash').notNull(),
  ownerUid: text('owner_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    sku: text('sku').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    section: text('section'),
    equipment: text('equipment'),
    unit: text('unit'),
    storageCondition: text('storage_condition'),
    brandName: text('brand_name'),
    supplier: text('supplier'),
    expiryTracking: text('expiry_tracking'),
    expiryDate: text('expiry_date'),
    openingStock: integer('opening_stock').notNull().default(0),
    stockIn: integer('stock_in').notNull().default(0),
    stockOut: integer('stock_out').notNull().default(0),
    reorderLevel: integer('reorder_level').notNull().default(5),
    maximumStock: integer('maximum_stock'),
    unitCostCents: integer('unit_cost_cents').notNull().default(0),
    archived: boolean('archived').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('products_user_sku_idx').on(table.userUid, table.sku),
  ]
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: serial('id').primaryKey(),
    movementCode: text('movement_code').notNull(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // 'IN' | 'OUT'
    quantity: integer('quantity').notNull(),
    unitCostCents: integer('unit_cost_cents').notNull().default(0),
    movementDate: text('movement_date').notNull(), // YYYY-MM-DD
    reference: text('reference').notNull().default(''),
    notes: text('notes').notNull().default(''),
    reversedMovementId: integer('reversed_movement_id'),
    isReversed: boolean('is_reversed').notNull().default(false),
    orderId: integer('order_id'),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('stock_movements_user_idempotency_idx').on(
      table.userUid,
      table.idempotencyKey
    ),
  ]
);

export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  orderNumber: text('order_number').notNull(),
  userUid: text('user_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  orderType: text('order_type').notNull(), // 'SALES' | 'PURCHASE'
  partyName: text('party_name').notNull(),
  orderDate: text('order_date').notNull(), // YYYY-MM-DD
  status: text('status').notNull().default('DRAFT'), // 'DRAFT' | 'COMPLETED' | 'RECEIVED'
  notes: text('notes').notNull().default(''),
  processedAt: timestamp('processed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  userUid: text('user_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  productId: integer('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  quantity: integer('quantity').notNull(),
  unitCostCents: integer('unit_cost_cents').notNull().default(0),
});

export const usersRelations = relations(users, ({ many }) => ({
  products: many(products),
  stockMovements: many(stockMovements),
  orders: many(orders),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  owner: one(users, {
    fields: [products.userUid],
    references: [users.uid],
  }),
  movements: many(stockMovements),
  orderItems: many(orderItems),
}));

export const stockMovementsRelations = relations(stockMovements, ({ one }) => ({
  owner: one(users, {
    fields: [stockMovements.userUid],
    references: [users.uid],
  }),
  product: one(products, {
    fields: [stockMovements.productId],
    references: [products.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  owner: one(users, {
    fields: [orders.userUid],
    references: [users.uid],
  }),
  items: many(orderItems),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));
