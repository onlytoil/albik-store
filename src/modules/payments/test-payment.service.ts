export function createTestPaymentService(database: D1Database) {
	return {
		async pay(orderId: string, userId: number) {
			const now = Date.now();

			const results = await database.batch([
				database
					.prepare(
						`
                    INSERT INTO test_payments (
                        order_id,
                        amount_kopecks,
                        created_at
                    )
                    SELECT id, price_kopecks, ?
                    FROM orders
                    WHERE id = ?
                      AND user_id = ?
                      AND status = 'awaiting_test_payment'
                      AND expires_at > ?
                    ON CONFLICT(order_id) DO NOTHING
                `,
					)
					.bind(now, orderId, userId, now),

				database
					.prepare(
						`
                    UPDATE orders
                    SET status = 'test_paid',
                        updated_at = ?
                    WHERE id = ?
                      AND user_id = ?
                      AND status = 'awaiting_test_payment'
                      AND expires_at > ?
                      AND EXISTS (
                          SELECT 1 FROM test_payments
                          WHERE order_id = orders.id
                      )
                    RETURNING id
                `,
					)
					.bind(now, orderId, userId, now),
			]);

			return results[1].results.length === 1;
		},
	};
}
