CREATE TABLE `exchange_rates` (
	`currency` text PRIMARY KEY NOT NULL,
	`rate` real NOT NULL,
	`source_updated_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
