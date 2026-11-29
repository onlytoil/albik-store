type DailyStats = {
    date: string;
    revenueKopecks: number;
    profitKopecks: number;
    orders: number;
};

const DAY = 24 * 60 * 60 * 1000;
const TIMEZONE_OFFSET = 5 * 60 * 60 * 1000;

export async function getAnalytics(
    database: D1Database,
    days: number
) {
    if (![7, 30, 90].includes(days)) {
        throw new Error("Invalid period");
    }

    const today = Math.floor(
        (Date.now() + TIMEZONE_OFFSET) / DAY
    ) * DAY;

    const start = today - (days - 1) * DAY;

    const { results } = await database.prepare(`
        SELECT
            date(
                p.created_at / 1000,
                'unixepoch',
                '+5 hours'
            ) AS date,

            SUM(p.amount_kopecks) AS revenueKopecks,

            SUM(CASE
                WHEN o.status = 'test_completed'
                THEN o.expected_profit_kopecks
                ELSE 0
            END) AS profitKopecks,

            COUNT(*) AS orders

        FROM test_payments p

        JOIN orders o
            ON o.id = p.order_id

        WHERE p.created_at >= ?
          AND p.created_at < ?

        GROUP BY date
        ORDER BY date ASC
    `)
        .bind(
            start - TIMEZONE_OFFSET,
            today + DAY - TIMEZONE_OFFSET
        )
        .all<DailyStats>();

    const indexed = new Map(
        results.map(row => [row.date, row])
    );

    const chart = Array.from(
        { length: days },
        (_, index) => {
            const date = new Date(
                start + index * DAY
            ).toISOString().slice(0, 10);

            return indexed.get(date) ?? {
                date,
                revenueKopecks: 0,
                profitKopecks: 0,
                orders: 0,
            };
        }
    );

    return {
        mode: "test",
        days,
        chart,
    };
}