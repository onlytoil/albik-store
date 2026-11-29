CREATE INDEX `orders_user_created_idx` ON `orders` (`user_id`, `created_at`, `id`);
--> statement-breakpoint
CREATE INDEX `orders_created_idx` ON `orders` (`created_at`, `id`);
--> statement-breakpoint
CREATE INDEX `orders_status_expiry_idx` ON `orders` (`status`, `expires_at`);
--> statement-breakpoint
CREATE INDEX `orders_status_dispatch_idx` ON `orders` (`status`, `test_dispatch_count`, `test_dispatch_at`);
--> statement-breakpoint
CREATE INDEX `test_payments_created_idx` ON `test_payments` (`created_at`);
--> statement-breakpoint
CREATE INDEX `test_supplier_orders_created_idx` ON `test_supplier_orders` (`created_at`);
--> statement-breakpoint
CREATE INDEX `order_events_type_created_idx` ON `order_events` (`event`, `created_at`);
