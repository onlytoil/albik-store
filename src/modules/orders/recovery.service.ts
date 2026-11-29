import type { OrderJob } from "./order-job";
import { createDispatchService } from "./dispatch.service";

type PendingOrder = {
    id: string;
    user_id: number;
};

export async function recoverOrders(
    database: D1Database,
    queue: Queue<OrderJob>
) {
    const dispatchService = createDispatchService(
        database,
        queue
    );

    const now = Date.now();
    const cutoff = now - 5 * 60 * 1000;
    // Expire only unpaid quotes, in bounded batches. The audit trigger records changes.
    await database.prepare(`
        UPDATE orders SET status='expired', updated_at=?
        WHERE id IN (
            SELECT o.id FROM orders o
            WHERE o.status IN ('draft','awaiting_test_payment') AND o.expires_at<=?
              AND NOT EXISTS (SELECT 1 FROM test_payments p WHERE p.order_id=o.id)
            ORDER BY o.expires_at, o.id LIMIT 100
        )
        AND status IN ('draft','awaiting_test_payment')
    `).bind(now,now).run();

    const { results } = await database.prepare(`
        SELECT o.id, o.user_id
        FROM orders o
        JOIN test_payments p
            ON p.order_id = o.id
        WHERE o.status = 'test_paid'
          AND o.test_dispatch_count < 3
          AND (o.test_lock_until IS NULL OR o.test_lock_until <= ?)
          AND (
              o.test_dispatch_at IS NULL
              OR o.test_dispatch_at <= ?
          )
        ORDER BY o.created_at ASC
        LIMIT 10
    `).bind(now, cutoff).all<PendingOrder>();

    for (const order of results) {
        try {
            await dispatchService.dispatch(
                order.id,
                order.user_id
            );
        } catch {
            console.error(
                "[Recovery] Failed to queue:",
                order.id
            );
        }
    }

    console.log(
        "[Recovery] Checked orders:",
        results.length
    );
}