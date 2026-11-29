const PAGE_SIZE = 5;

type ProfileStats = {
    totalOrders: number;
    totalStars: number;
    totalSpent: number;
};

type HistoryOrder = {
    id: string;
    recipient: string;
    quantity: number;
    priceKopecks: number;
    status: string;
    createdAt: number;
    expiresAt: number;
};

export function createProfileService(
    database: D1Database
) {
    return {
        async getStats(userId: number) {
            const stats = await database.prepare(`
                SELECT
                    COUNT(*) AS totalOrders,
                    COALESCE(SUM(o.quantity), 0) AS totalStars,
                    COALESCE(SUM(p.amount_kopecks), 0) AS totalSpent
                FROM orders o
                JOIN test_payments p
                    ON p.order_id = o.id
                WHERE o.user_id = ?
                  AND o.status = 'test_completed'
            `)
                .bind(userId)
                .first<ProfileStats>();

            return stats ?? {
                totalOrders: 0,
                totalStars: 0,
                totalSpent: 0,
            };
        },

        async getHistory(
            userId: number,
            page: number
        ) {
            const offset = page * PAGE_SIZE;

            const { results } = await database.prepare(`
                SELECT
                    id,
                    recipient,
                    quantity,
                    price_kopecks AS priceKopecks,
                    status,
                    created_at AS createdAt,
                    expires_at AS expiresAt
                FROM orders
                WHERE user_id = ?
                  AND status NOT IN ('draft', 'cancelled')
                ORDER BY created_at DESC, id DESC
                LIMIT ? OFFSET ?
            `)
                .bind(
                    userId,
                    PAGE_SIZE + 1,
                    offset
                )
                .all<HistoryOrder>();

            return {
                orders: results.slice(0, PAGE_SIZE),
                hasNext: results.length > PAGE_SIZE,
            };
        },
    };
}