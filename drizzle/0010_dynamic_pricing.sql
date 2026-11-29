CREATE TABLE `pricing_settings_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`min_usdt_rate` real NOT NULL,
	`markup_percent` real NOT NULL,
	`payment_fee_percent` real NOT NULL,
	`created_at` integer NOT NULL
);
