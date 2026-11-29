CREATE TABLE `test_payments` (
	`order_id` text PRIMARY KEY NOT NULL,
	`amount_kopecks` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
