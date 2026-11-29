ALTER TABLE `orders` ADD `test_dispatch_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `test_dispatch_count` integer DEFAULT 0 NOT NULL;