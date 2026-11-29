CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`recipient` text NOT NULL,
	`quantity` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`cost_usdt_micros` integer NOT NULL,
	`usdt_rate` real NOT NULL,
	`cost_kopecks` integer NOT NULL,
	`price_kopecks` integer NOT NULL,
	`fee_kopecks` integer NOT NULL,
	`expected_profit_kopecks` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
