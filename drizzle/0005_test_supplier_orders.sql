CREATE TABLE `test_supplier_orders` (
	`order_id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`cost_usdt_micros` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
