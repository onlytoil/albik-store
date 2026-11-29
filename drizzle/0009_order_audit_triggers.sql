-- Custom SQL migration file, put your code below! --
CREATE TRIGGER orders_audit_created
AFTER INSERT ON orders
BEGIN
    INSERT INTO order_events (
        order_id,
        event,
        new_status,
        created_at
    )
    VALUES (
        NEW.id,
        'order_created',
        NEW.status,
        NEW.created_at
    );
END;

--> statement-breakpoint

CREATE TRIGGER orders_audit_status
AFTER UPDATE OF status ON orders
WHEN OLD.status IS NOT NEW.status
BEGIN
    INSERT INTO order_events (
        order_id,
        event,
        old_status,
        new_status,
        created_at
    )
    VALUES (
        NEW.id,
        'status_changed',
        OLD.status,
        NEW.status,
        NEW.updated_at
    );
END;

--> statement-breakpoint

CREATE TRIGGER orders_audit_dispatch
AFTER UPDATE OF test_dispatch_count ON orders
WHEN NEW.test_dispatch_count > OLD.test_dispatch_count
BEGIN
    INSERT INTO order_events (
        order_id,
        event,
        detail,
        created_at
    )
    VALUES (
        NEW.id,
        'dispatch_attempt',
        CAST(NEW.test_dispatch_count AS TEXT),
        COALESCE(
            NEW.test_dispatch_at,
            NEW.updated_at
        )
    );
END;