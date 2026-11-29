CREATE TABLE `purchase_sessions` (
	`user_id` integer PRIMARY KEY NOT NULL,
	`stage` text NOT NULL,
	`recipient` text,
	`quantity` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
