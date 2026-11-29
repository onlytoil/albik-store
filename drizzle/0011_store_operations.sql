CREATE TABLE `store_alert_deliveries` (
	`order_id` text NOT NULL,
	`kind` text NOT NULL,
	`attempts` integer NOT NULL,
	`last_attempt_at` integer NOT NULL,
	`sent_at` integer,
	PRIMARY KEY(`order_id`, `kind`),
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `store_operation_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`packages_json` text NOT NULL,
	`custom_enabled` integer NOT NULL,
	`maintenance` integer NOT NULL,
	`alerts_enabled` integer NOT NULL,
	`created_at` integer NOT NULL
);
