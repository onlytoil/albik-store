import type {
    StarsProvider
} from "../../providers/stars.provider";

const LOCK_TTL = 60 * 1000;

type TestOrder = {
    id: string;
    recipient: string;
    quantity: number;
};

export function createFulfillmentService(
    database: D1Database,
    provider: StarsProvider
) {
    async function processTestOrder(
            orderId: string,
            userId: number
        ): Promise<"completed" | "already_completed" | "unavailable"> {
            const now = Date.now();
            const lockToken = crypto.randomUUID();

            // Получаем право на обработку заказа
            const order = await database.prepare(`
                UPDATE orders
                SET test_lock_token = ?,
                    test_lock_until = ?
                WHERE id = ?
                  AND user_id = ?
                  AND status = 'test_paid'
                  AND (
                      test_lock_until IS NULL
                      OR test_lock_until <= ?
                  )
                  AND EXISTS (
                      SELECT 1 FROM test_payments
                      WHERE order_id = orders.id
                  )
                RETURNING id, recipient, quantity
            `)
                .bind(
                    lockToken,
                    now + LOCK_TTL,
                    orderId,
                    userId,
                    now
                )
                .first<TestOrder>();

            // Не удалось получить блокировку
            if (!order) {
                const existing = await database.prepare(`
                    SELECT o.status
                    FROM orders o
                    JOIN test_payments p
                        ON p.order_id = o.id
                    WHERE o.id = ?
                      AND o.user_id = ?
                `)
                    .bind(orderId, userId)
                    .first<{ status: string }>();

                return existing?.status === "test_completed" ? "already_completed" : "unavailable";
            }

            console.log("[Fulfillment] Lock acquired:", orderId);

            try {
                // Выполняем только тестовый запрос
                const result = await provider.testOrder(
                    order.id,
                    order.recipient,
                    order.quantity
                );

                const completedAt = Date.now();

                const costUsdtMicros = Math.round(
                    result.priceUsdt * 1000000
                );

                if (!Number.isSafeInteger(costUsdtMicros) || costUsdtMicros < 1) {
                    throw new Error("Invalid test supplier cost");
                }

                // Сохраняем результат и снимаем блокировку
                const results = await database.batch([
                    database.prepare(`
                        INSERT INTO test_supplier_orders (
                            order_id,
                            provider,
                            cost_usdt_micros,
                            created_at
                        )
                        SELECT id, 'mock', ?, ?
                        FROM orders
                        WHERE id = ?
                          AND user_id = ?
                          AND status = 'test_paid'
                          AND test_lock_token = ?
                        ON CONFLICT(order_id) DO NOTHING
                    `).bind(
                        costUsdtMicros,
                        completedAt,
                        orderId,
                        userId,
                        lockToken
                    ),

                    database.prepare(`
                        UPDATE orders
                        SET status = 'test_completed',
                            updated_at = ?,
                            test_lock_token = NULL,
                            test_lock_until = NULL
                        WHERE id = ?
                          AND user_id = ?
                          AND status = 'test_paid'
                          AND test_lock_token = ?
                          AND EXISTS (
                              SELECT 1
                              FROM test_supplier_orders
                              WHERE order_id = orders.id
                          )
                        RETURNING id
                    `).bind(
                        completedAt,
                        orderId,
                        userId,
                        lockToken
                    ),
                ]);

                if (results[1].results.length !== 1) {
                    return "unavailable";
                }

                console.log(
                    "[Fulfillment] Order completed:",
                    orderId
                );

                return "completed";

            } catch (error) {
                // Освобождаем собственную блокировку
                try {
                    await database.prepare(`
                        UPDATE orders
                        SET test_lock_token = NULL,
                            test_lock_until = NULL
                        WHERE id = ?
                          AND user_id = ?
                          AND test_lock_token = ?
                    `)
                        .bind(orderId, userId, lockToken)
                        .run();

                } catch {
                    console.error(
                        "[Fulfillment] Lock release failed:",
                        orderId
                    );
                }

                throw error;
            }
        }
    return {
        processTestOrder,
        async fulfillTestOrder(orderId: string, userId: number) {
            return (await processTestOrder(orderId, userId)) !== "unavailable";
        },
    };
}