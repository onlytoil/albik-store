type OrderErrorEvent =
    | "dispatch_failed"
    | "fulfillment_failed"
    | "notification_failed";

export async function logOrderError(
    database: D1Database,
    orderId: string,
    event: OrderErrorEvent,
    detail: string
) {
    try {
        await database.prepare(`
            INSERT INTO order_events (
                order_id,
                event,
                detail,
                created_at
            )
            SELECT id, ?, ?, ?
            FROM orders
            WHERE id = ?
        `)
            .bind(
                event,
                detail,
                Date.now(),
                orderId
            )
            .run();

    } catch {
        console.error(
            "[Audit] Failed to save event:",
            event,
            orderId
        );
    }
}