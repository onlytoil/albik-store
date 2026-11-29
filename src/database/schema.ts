import { integer, real, sqliteTable, text, index, primaryKey } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
	id: integer('id').primaryKey(),

	username: text('username'),

	createdAt: integer('created_at').notNull(),

	updatedAt: integer('updated_at').notNull(),
});

export const purchaseSessions = sqliteTable('purchase_sessions', {
	userId: integer('user_id')
		.primaryKey()
		.references(() => users.id),

	stage: text('stage', {
		enum: ['recipient', 'username', 'quantity', 'custom', 'review'],
	}).notNull(),

	recipient: text('recipient'),

	quantity: integer('quantity'),

	updatedAt: integer('updated_at').notNull(),
});

export const exchangeRates = sqliteTable('exchange_rates', {
	currency: text('currency').primaryKey(),

	rate: real('rate').notNull(),

	sourceUpdatedAt: integer('source_updated_at').notNull(),

	updatedAt: integer('updated_at').notNull(),
});

export const orders = sqliteTable('orders', {
	id: text('id').primaryKey(),

	userId: integer('user_id')
		.notNull()
		.references(() => users.id),

	recipient: text('recipient').notNull(),

	quantity: integer('quantity').notNull(),

	status: text('status', {
		enum: ['draft', 'awaiting_test_payment', 'test_paid', 'test_completed', 'cancelled', 'expired'],
	})
		.notNull()
		.default('draft'),

	costUsdtMicros: integer('cost_usdt_micros').notNull(),

	usdtRate: real('usdt_rate').notNull(),

	costKopecks: integer('cost_kopecks').notNull(),

	priceKopecks: integer('price_kopecks').notNull(),

	feeKopecks: integer('fee_kopecks').notNull(),

	expectedProfitKopecks: integer('expected_profit_kopecks').notNull(),

	createdAt: integer('created_at').notNull(),

	updatedAt: integer('updated_at').notNull(),

	expiresAt: integer('expires_at').notNull(),

	testDispatchAt: integer('test_dispatch_at'),

	testDispatchCount: integer('test_dispatch_count').notNull().default(0),

	testLockToken: text('test_lock_token'),

	testLockUntil: integer('test_lock_until'),
}, table => [
    index('orders_user_created_idx').on(table.userId, table.createdAt, table.id),
    index('orders_created_idx').on(table.createdAt, table.id),
    index('orders_status_expiry_idx').on(table.status, table.expiresAt),
    index('orders_status_dispatch_idx').on(table.status, table.testDispatchCount, table.testDispatchAt),
]);

export const testPayments = sqliteTable('test_payments', {
	orderId: text('order_id')
		.primaryKey()
		.references(() => orders.id),

	amountKopecks: integer('amount_kopecks').notNull(),

	createdAt: integer('created_at').notNull(),
}, table => [index('test_payments_created_idx').on(table.createdAt)]);

export const testSupplierOrders = sqliteTable('test_supplier_orders', {
	orderId: text('order_id')
		.primaryKey()
		.references(() => orders.id),

	provider: text('provider').notNull(),

	costUsdtMicros: integer('cost_usdt_micros').notNull(),

	createdAt: integer('created_at').notNull(),
}, table => [index('test_supplier_orders_created_idx').on(table.createdAt)]);

export const orderEvents = sqliteTable(
    "order_events",
    {
        id: integer("id")
            .primaryKey({ autoIncrement: true }),

        orderId: text("order_id")
            .notNull()
            .references(() => orders.id),

        event: text("event").notNull(),

        oldStatus: text("old_status"),

        newStatus: text("new_status"),

        detail: text("detail"),

        createdAt: integer("created_at").notNull(),
    },
    (table) => [
        index("order_events_order_id_idx")
            .on(table.orderId),
        index("order_events_type_created_idx").on(table.event, table.createdAt),
    ]
);

export const pricingSettingsHistory = sqliteTable("pricing_settings_history", {
    id: integer("id").primaryKey({ autoIncrement: true }),
    minUsdtRate: real("min_usdt_rate").notNull(),
    markupPercent: real("markup_percent").notNull(),
    paymentFeePercent: real("payment_fee_percent").notNull(),
    createdAt: integer("created_at").notNull(),
});

export const storeOperationSettings = sqliteTable('store_operation_settings', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    packagesJson: text('packages_json').notNull(),
    customEnabled: integer('custom_enabled').notNull(),
    maintenance: integer('maintenance').notNull(),
    alertsEnabled: integer('alerts_enabled').notNull(),
    createdAt: integer('created_at').notNull(),
});

export const storeAlertDeliveries = sqliteTable('store_alert_deliveries', {
    orderId: text('order_id').notNull().references(() => orders.id),
    kind: text('kind').notNull(),
    attempts: integer('attempts').notNull(),
    lastAttemptAt: integer('last_attempt_at').notNull(),
    sentAt: integer('sent_at'),
}, table => [primaryKey({columns:[table.orderId,table.kind]})]);
