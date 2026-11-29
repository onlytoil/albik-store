import type { OrderJob } from './order-job';
import { logOrderError } from './audit.service';

const RETRY_INTERVAL = 5 * 60 * 1000;
const MAX_DISPATCH_ATTEMPTS = 3;

export function createDispatchService(database: D1Database, queue: Queue<OrderJob>) {
	return {
		async dispatch(orderId: string, userId: number) {
			const now = Date.now();

			const result = await database
				.prepare(
					`
                UPDATE orders
                SET test_dispatch_at = ?,
                    test_dispatch_count = test_dispatch_count + 1
                WHERE id = ?
                  AND user_id = ?
                  AND status = 'test_paid'
                  AND test_dispatch_count < ?
                  AND (test_lock_until IS NULL OR test_lock_until <= ?)
                  AND (
                      test_dispatch_at IS NULL
                      OR test_dispatch_at <= ?
                  )
                  AND EXISTS (
                      SELECT 1
                      FROM test_payments
                      WHERE order_id = orders.id
                  )
                RETURNING id
            `,
				)
				.bind(now, orderId, userId, MAX_DISPATCH_ATTEMPTS, now, now - RETRY_INTERVAL)
				.first<{ id: string }>();

			if (!result) {
				return false;
			}

			try {
				await queue.send({
					orderId,
					userId,
				});
			} catch (error) {
				await logOrderError(database, orderId, 'dispatch_failed', 'Queue send failed');

				throw error;
			}

			console.log('[Dispatch] Order queued:', orderId);

			return true;
		},
	};
}
