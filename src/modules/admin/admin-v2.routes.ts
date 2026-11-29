import { Hono } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import { HTTPException } from 'hono/http-exception';
import { MockStarsProvider, DEMO_USDT_RATE } from '../../providers/mock/mock.provider';
import { getPricingSettings, getPricingHistory, savePricingSettings, validatePricing } from '../pricing/settings.service';
import { createDispatchService } from '../orders/dispatch.service';
import type { OrderJob } from '../orders/order-job';
type Env = {
    DB: D1Database;
    ADMIN_PASSWORD: string;
    ORDERS_QUEUE: Queue<OrderJob>;
};
const PAGE = 25;
const DAY = 86400000;
const TZ = 5 * 3600000;
const STATUSES = ['draft', 'awaiting_test_payment', 'test_paid', 'test_completed', 'cancelled', 'expired'];
const EVENT_TYPES = ['order_created', 'status_changed', 'dispatch_attempt', 'dispatch_failed', 'fulfillment_failed', 'notification_failed', 'admin_retry_requested'];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function bounds(raw: string | undefined) {
    const days = Number(raw ?? '30');
    if (![7, 30, 90].includes(days))
        return null;
    const today = Math.floor((Date.now() + TZ) / DAY) * DAY;
    return { days, start: today - (days - 1) * DAY - TZ, end: today + DAY - TZ };
}
function pageNumber(raw: string | undefined) {
    const page = Number(raw ?? '1');
    return Number.isSafeInteger(page) && page >= 1 && page <= 100000 ? page : null;
}
async function paged(db: D1Database, sql: string, args: (string | number)[], page: number) {
    const { results } = await db.prepare(sql + ' LIMIT ? OFFSET ?').bind(...args, PAGE + 1, (page - 1) * PAGE).all();
    return { rows: results.slice(0, PAGE), page, hasNext: results.length > PAGE };
}
const orderColumns = `o.id, o.user_id AS userId, u.username, o.recipient, o.quantity, o.status,
 o.price_kopecks AS priceKopecks, o.cost_kopecks AS costKopecks, o.fee_kopecks AS feeKopecks,
 o.expected_profit_kopecks AS profitKopecks, o.created_at AS createdAt, o.updated_at AS updatedAt,
 o.expires_at AS expiresAt, o.test_dispatch_count AS dispatchCount, o.test_dispatch_at AS dispatchAt,
 o.test_lock_until AS lockUntil, o.cost_usdt_micros AS costUsdtMicros, o.usdt_rate AS usdtRate,
 p.amount_kopecks AS paidKopecks, p.created_at AS paidAt, s.cost_usdt_micros AS supplierCostMicros`;
const orderFrom = ` FROM orders o JOIN users u ON u.id=o.user_id
 LEFT JOIN test_payments p ON p.order_id=o.id LEFT JOIN test_supplier_orders s ON s.order_id=o.id`;
export function createAdminApi() {
    const api = new Hono<{
        Bindings: Env;
    }>();
    // Defense in depth: the existing /admin/* middleware also authenticates these routes.
    api.use('*', async (c, next) => {
        c.header('Cache-Control', 'no-store');
        if (!c.env.ADMIN_PASSWORD || c.env.ADMIN_PASSWORD.length < 32)
            return c.text('Admin unavailable', 503);
        return basicAuth({ username: 'admin', password: c.env.ADMIN_PASSWORD, realm: 'Albik Store Admin' })(c, next);
    });
    api.onError((err, c) => {
        if (err instanceof HTTPException) {
            const response = err.getResponse();
            const headers = new Headers(response.headers);
            headers.set('Cache-Control', 'no-store');
            return new Response(response.body, {
                status: response.status,
                statusText: response.statusText,
                headers,
            });
        }
        console.error('[Admin v2]', err.name);
        c.header('Cache-Control', 'no-store');
        return c.json({ error: 'Ошибка сервера' }, 500);
    });
    api.get('/overview', async (c) => {
        const b = bounds(c.req.query('days'));
        if (!b)
            return c.json({ error: 'Некорректный период' }, 400);
        const db = c.env.DB;
        const [stats, users, orders, recent, daily] = await Promise.all([
            db.prepare(`SELECT COALESCE(SUM(p.amount_kopecks),0) revenueKopecks, COUNT(*) paidOrders,
                COUNT(CASE WHEN o.status='test_completed' THEN 1 END) completedOrders,
                COUNT(CASE WHEN o.status='test_paid' THEN 1 END) pendingOrders,
                COALESCE(SUM(CASE WHEN o.status='test_completed' THEN o.quantity ELSE 0 END),0) totalStars,
                COALESCE(SUM(CASE WHEN o.status='test_completed' THEN o.cost_kopecks ELSE 0 END),0) costKopecks,
                COALESCE(SUM(CASE WHEN o.status='test_completed' THEN o.fee_kopecks ELSE 0 END),0) feeKopecks,
                COALESCE(SUM(CASE WHEN o.status='test_completed' THEN o.expected_profit_kopecks ELSE 0 END),0) profitKopecks,
                COALESCE(SUM(CASE WHEN o.status='test_completed' THEN p.amount_kopecks ELSE 0 END),0) completedRevenueKopecks,
                COALESCE(SUM(CASE WHEN o.status='test_completed' THEN s.cost_usdt_micros ELSE 0 END),0) supplierCostMicros
                FROM test_payments p JOIN orders o ON o.id=p.order_id LEFT JOIN test_supplier_orders s ON s.order_id=o.id WHERE p.created_at>=? AND p.created_at<?`).bind(b.start, b.end).first(),
            db.prepare('SELECT COUNT(*) total FROM users').first<{
                total: number;
            }>(),
            db.prepare('SELECT COUNT(*) total FROM orders WHERE created_at>=? AND created_at<?').bind(b.start, b.end).first<{
                total: number;
            }>(),
            db.prepare('SELECT ' + orderColumns + orderFrom + ' ORDER BY o.created_at DESC,o.id DESC LIMIT 8').all(),
            db.prepare(`SELECT date(p.created_at/1000,'unixepoch','+5 hours') date, SUM(p.amount_kopecks) revenueKopecks,
                SUM(CASE WHEN o.status='test_completed' THEN o.expected_profit_kopecks ELSE 0 END) profitKopecks, COUNT(*) orders
                FROM test_payments p JOIN orders o ON o.id=p.order_id WHERE p.created_at>=? AND p.created_at<? GROUP BY date ORDER BY date`).bind(b.start, b.end).all<{
                date: string;
                revenueKopecks: number;
                profitKopecks: number;
                orders: number;
            }>(),
        ]);
        const byDate = new Map(daily.results.map(r => [r.date, r]));
        const chart = Array.from({ length: b.days }, (_, i) => { const date = new Date(b.start + TZ + i * DAY).toISOString().slice(0, 10); return byDate.get(date) ?? { date, revenueKopecks: 0, profitKopecks: 0, orders: 0 }; });
        return c.json({ mode: 'test', stats: { ...stats, totalUsers: users?.total ?? 0, totalOrders: orders?.total ?? 0 }, chart, recentOrders: recent.results });
    });
    api.get('/orders', async (c) => {
        const page = pageNumber(c.req.query('page'));
        if (!page)
            return c.json({ error: 'Некорректная страница' }, 400);
        const q = (c.req.query('q') ?? '').trim().slice(0, 100).replace(/^@/, '');
        const status = c.req.query('status') ?? '';
        if (status && !STATUSES.includes(status))
            return c.json({ error: 'Некорректный статус' }, 400);
        const conditions = ['1=1'];
        const args: (string | number)[] = [];
        if (status === 'expired') {
            conditions.push("(o.status='expired' OR (o.status IN ('draft','awaiting_test_payment') AND o.expires_at<=?))");
            args.push(Date.now());
        }
        else if (status === 'awaiting_test_payment' || status === 'draft') {
            conditions.push('o.status=? AND o.expires_at>?');
            args.push(status, Date.now());
        }
        else if (status) {
            conditions.push('o.status=?');
            args.push(status);
        }
        if (q) {
            conditions.push("(instr(lower(o.id),lower(?))>0 OR instr(lower(o.recipient),lower(?))>0 OR instr(lower(COALESCE(u.username,'')),lower(?))>0 OR CAST(o.user_id AS TEXT)=?)");
            args.push(q, q, q, q);
        }
        const user = c.req.query('user');
        if (user) {
            if (!/^\d{1,16}$/.test(user) || !Number.isSafeInteger(Number(user)))
                return c.json({ error: 'Некорректный ID' }, 400);
            conditions.push('o.user_id=?');
            args.push(Number(user));
        }
        return c.json(await paged(c.env.DB, 'SELECT ' + orderColumns + orderFrom + ' WHERE ' + conditions.join(' AND ') + ' ORDER BY o.created_at DESC,o.id DESC', args, page));
    });
    api.get('/orders/:id', async (c) => {
        const id = c.req.param('id');
        if (!UUID.test(id))
            return c.json({ error: 'Некорректный ID' }, 400);
        const order = await c.env.DB.prepare('SELECT ' + orderColumns + orderFrom + ' WHERE o.id=?').bind(id).first();
        if (!order)
            return c.json({ error: 'Заказ не найден' }, 404);
        const events = await c.env.DB.prepare('SELECT id, order_id AS orderId,event,old_status AS oldStatus,new_status AS newStatus,detail,created_at AS createdAt FROM order_events WHERE order_id=? ORDER BY id DESC LIMIT 100').bind(id).all();
        return c.json({ order, events: events.results });
    });
    api.post('/orders/:id/retry', async (c) => {
        // Basic Auth credentials can be sent automatically by a browser: reject cross-origin mutations.
        if (c.req.header('Origin') !== new URL(c.req.url).origin || c.req.header('X-Albik-Action') !== 'retry-test')
            return c.json({ error: 'Запрещённый источник запроса' }, 403);
        const id = c.req.param('id');
        if (!UUID.test(id))
            return c.json({ error: 'Некорректный ID' }, 400);
        const db = c.env.DB;
        const now = Date.now();
        const order = await db.prepare(`SELECT o.user_id userId,o.test_dispatch_count dispatchCount,o.test_dispatch_at dispatchAt,o.test_lock_until lockUntil FROM orders o JOIN test_payments p ON p.order_id=o.id WHERE o.id=? AND o.status='test_paid'`).bind(id).first<{
            userId: number;
            dispatchCount: number;
            dispatchAt: number | null;
            lockUntil: number | null;
        }>();
        if (!order)
            return c.json({ error: 'Только оплаченный незавершённый тестовый заказ можно повторить' }, 409);
        if ((order.lockUntil ?? 0) > now || (order.dispatchAt ?? 0) > now - 300000)
            return c.json({ error: 'Заказ занят или ещё не прошло 5 минут' }, 409);
        // Explicit admin recovery of exhausted dispatch attempts. Never changes a payment or a completed order.
        if (order.dispatchCount >= 3) {
            const reset = await db.prepare(`UPDATE orders SET test_dispatch_count=0 WHERE id=? AND status='test_paid' AND test_dispatch_count>=3 AND (test_lock_until IS NULL OR test_lock_until<=?) AND (test_dispatch_at IS NULL OR test_dispatch_at<=?) RETURNING id`).bind(id, now, now - 300000).first();
            if (!reset)
                return c.json({ error: 'Состояние заказа изменилось' }, 409);
        }
        await db.prepare(`INSERT INTO order_events(order_id,event,detail,created_at) VALUES(?,'admin_retry_requested','Manual test recovery',?)`).bind(id, now).run();
        try {
            const queued = await createDispatchService(db, c.env.ORDERS_QUEUE).dispatch(id, order.userId);
            if (!queued)
                return c.json({ error: 'Заказ уже обрабатывается или изменился' }, 409);
            return c.json({ ok: true });
        }
        catch {
            return c.json({ error: 'Не удалось отправить в очередь; автоматическое восстановление остаётся активным' }, 503);
        }
    });
    api.get('/clients', async (c) => {
        const page = pageNumber(c.req.query('page'));
        if (!page)
            return c.json({ error: 'Некорректная страница' }, 400);
        const q = (c.req.query('q') ?? '').trim().slice(0, 100).replace(/^@/, '');
        return c.json(await paged(c.env.DB, `SELECT u.id,u.username,u.created_at createdAt,COUNT(p.order_id) paidOrders,
            COALESCE(SUM(p.amount_kopecks),0) revenueKopecks, COALESCE(SUM(CASE WHEN o.status='test_completed' THEN o.quantity ELSE 0 END),0) totalStars
            FROM users u LEFT JOIN orders o ON o.user_id=u.id LEFT JOIN test_payments p ON p.order_id=o.id
            WHERE (?='' OR instr(lower(COALESCE(u.username,'')),lower(?))>0 OR CAST(u.id AS TEXT)=?) GROUP BY u.id ORDER BY u.created_at DESC,u.id DESC`, [q, q, q], page));
    });
    api.get('/events', async (c) => {
        const page = pageNumber(c.req.query('page'));
        if (!page)
            return c.json({ error: 'Некорректная страница' }, 400);
        const event = c.req.query('event') ?? '';
        if (event && !EVENT_TYPES.includes(event))
            return c.json({ error: 'Некорректное событие' }, 400);
        const q = (c.req.query('q') ?? '').trim().slice(0, 100);
        return c.json(await paged(c.env.DB, `SELECT id,order_id orderId,event,old_status oldStatus,new_status newStatus,detail,created_at createdAt FROM order_events WHERE (?='' OR event=?) AND (?='' OR instr(lower(order_id),lower(?))>0) ORDER BY id DESC`, [event, event, q, q], page));
    });
    api.get('/provider', async (c) => {
        const [events, last] = await Promise.all([
            c.env.DB.prepare(`SELECT COUNT(*) failures FROM order_events WHERE event IN ('dispatch_failed','fulfillment_failed') AND created_at>=?`).bind(Date.now() - DAY).first<{
                failures: number;
            }>(),
            c.env.DB.prepare('SELECT created_at createdAt,cost_usdt_micros costUsdtMicros FROM test_supplier_orders ORDER BY created_at DESC LIMIT 1').first(),
        ]);
        return c.json({ mockReady: true, rate: DEMO_USDT_RATE, failures: events?.failures ?? 0, last });
    });
    api.post('/provider/check', async (c) => {
        if (c.req.header('Origin') !== new URL(c.req.url).origin || c.req.header('X-Albik-Action') !== 'check-provider')
            return c.json({ error: 'Запрещённый источник запроса' }, 403);
        const start = Date.now();
        try {
            const price = await new MockStarsProvider().getPrice(100);
            return c.json({ price, latencyMs: Date.now() - start, checkedAt: Date.now() });
        }
        catch {
            return c.json({ error: 'Тестовый запрос цены не выполнен' }, 502);
        }
    });
    api.get('/settings', async c => {
        const current = await getPricingSettings(c.env.DB);
        return c.json({ mode: 'test', editable: true, ...current, history: await getPricingHistory(c.env.DB) });
    });
    api.post('/settings', async c => {
        if (c.req.header('Origin') !== new URL(c.req.url).origin || c.req.header('X-Albik-Action') !== 'save-test-pricing') return c.json({ error: 'Запрещённый источник запроса' }, 403);
        if (c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return c.json({ error: 'Ожидается JSON' }, 415);
        const raw = await c.req.text();
        if (raw.length > 2048) return c.json({ error: 'Слишком большой запрос' }, 413);
        let body: { version?: unknown; pricing?: unknown };
        try { const value: unknown = JSON.parse(raw); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); body = value; }
        catch { return c.json({ error: 'Некорректный JSON' }, 400); }
        const pricing = validatePricing(body.pricing);
        if (!pricing || typeof body.version !== 'number' || !Number.isSafeInteger(body.version) || body.version < 0) return c.json({ error: 'Проверь значения настроек' }, 400);
        const saved = await savePricingSettings(c.env.DB, body.version, pricing);
        if (!saved) return c.json({ error: 'Настройки уже изменились. Нажми Обновить и попробуй снова.' }, 409);
        return c.json({ mode: 'test', editable: true, ...saved, history: await getPricingHistory(c.env.DB) });
    });
    return api;
}
