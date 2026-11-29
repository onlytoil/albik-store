export function createAdminService(
    database: D1Database
) {
    return {
        async getOverview() {
            const [stats, users, recent] =
                await Promise.all([
                    database.prepare(`
                        SELECT
                            COUNT(*) AS totalOrders,

                            COUNT(CASE
                                WHEN o.status = 'test_completed'
                                THEN 1
                            END) AS completedOrders,

                            COUNT(CASE
                                WHEN o.status = 'test_paid'
                                THEN 1
                            END) AS pendingOrders,

                            COALESCE(
                                SUM(p.amount_kopecks), 0
                            ) AS revenueKopecks,

                            COALESCE(SUM(CASE
                                WHEN o.status = 'test_completed'
                                THEN o.expected_profit_kopecks
                                ELSE 0
                            END), 0) AS profitKopecks,

                            COALESCE(SUM(CASE
                                WHEN o.status = 'test_completed'
                                THEN o.quantity
                                ELSE 0
                            END), 0) AS totalStars

                        FROM orders o
                        LEFT JOIN test_payments p
                            ON p.order_id = o.id
                    `).first(),

                    database.prepare(`
                        SELECT COUNT(*) AS total
                        FROM users
                    `).first<{ total: number }>(),

                    database.prepare(`
                        SELECT
                            id,
                            quantity,
                            price_kopecks AS priceKopecks,
                            status,
                            created_at AS createdAt
                        FROM orders
                        ORDER BY created_at DESC, id DESC
                        LIMIT 10
                    `).all(),
                ]);

            return {
                mode: "test",
                stats: {
                    ...stats,
                    totalUsers: users?.total ?? 0,
                },
                recentOrders: recent.results,
            };
        },
    };
}