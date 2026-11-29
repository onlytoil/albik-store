import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { applyD1Migrations } from 'cloudflare:test';
import { createAdminApi } from '../src/modules/admin/admin-v2.routes';
import type { OrderJob } from '../src/modules/orders/order-job';
const local = env as unknown as {
    DB: D1Database;
    TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
    ORDERS_QUEUE: Queue<OrderJob>;
};
const password = 'unit-test-password-not-a-real-secret-12345';
const bindings = { DB: local.DB, ADMIN_PASSWORD: password, ORDERS_QUEUE: local.ORDERS_QUEUE };
const authorization = 'Basic ' + btoa('admin:' + password);
const api = createAdminApi();
const orderId = '11111111-2222-4333-8444-555555555555';
const origin = 'https://example.com';
function request(path: string, init: RequestInit = {}) { return api.fetch(new Request(origin + path, { ...init, headers: { Authorization: authorization, ...init.headers } }), bindings); }
beforeAll(async () => {
    await applyD1Migrations(local.DB, local.TEST_MIGRATIONS);
    const now = Date.now();
    await local.DB.prepare('INSERT INTO users(id,username,created_at,updated_at) VALUES(?,?,?,?)').bind(777777777, 'admin_fixture', now, now).run();
    await local.DB.prepare(`INSERT INTO orders(id,user_id,recipient,quantity,status,cost_usdt_micros,usdt_rate,cost_kopecks,price_kopecks,fee_kopecks,expected_profit_kopecks,created_at,updated_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(orderId, 777777777, 'fixture_recipient', 100, 'test_completed', 1515000, 88.28, 13375, 13800, 414, 11, now, now, now + 300000).run();
    await local.DB.prepare('INSERT INTO test_payments(order_id,amount_kopecks,created_at) VALUES(?,?,?)').bind(orderId, 13800, now).run();
    await local.DB.prepare('INSERT INTO test_supplier_orders(order_id,provider,cost_usdt_micros,created_at) VALUES(?,?,?,?)').bind(orderId, 'mock', 1515000, now).run();
});
describe('Admin API v2', () => {
    it('rejects unauthenticated requests', async () => { const response = await api.fetch(new Request(origin + '/overview'), bindings); expect(response.status).toBe(401); });
    it('rejects unsupported periods', async () => { expect((await request('/overview?days=1')).status).toBe(400); });
    it('reads overview and fills all calendar days', async () => { const response = await request('/overview?days=7'); expect(response.status).toBe(200); const data = await response.json<{
        mode: string;
        stats: {
            revenueKopecks: number;
        };
        chart: unknown[];
    }>(); expect(data.mode).toBe('test'); expect(data.stats.revenueKopecks).toBeGreaterThanOrEqual(13800); expect(data.chart).toHaveLength(7); });
    it('finds the order by recipient', async () => { const response = await request('/orders?q=fixture_recipient'); expect(response.status).toBe(200); const data = await response.json<{
        rows: {
            id: string;
        }[];
    }>(); expect(data.rows.map(r => r.id)).toContain(orderId); });
    it('reads order and its audit history', async () => { const response = await request('/orders/' + orderId); expect(response.status).toBe(200); const data = await response.json<{
        order: {
            id: string;
        };
        events: {
            event: string;
        }[];
    }>(); expect(data.order.id).toBe(orderId); expect(data.events.map(e => e.event)).toContain('order_created'); });
    it('rejects cross-origin retry', async () => { const response = await request('/orders/' + orderId + '/retry', { method: 'POST', headers: { Origin: 'https://invalid.example', 'X-Albik-Action': 'retry-test' } }); expect(response.status).toBe(403); });
    it('does not requeue a completed order', async () => { const response = await request('/orders/' + orderId + '/retry', { method: 'POST', headers: { Origin: origin, 'X-Albik-Action': 'retry-test' } }); expect(response.status).toBe(409); });
    it('checks the local provider without a key', async () => { const response = await request('/provider/check', { method: 'POST', headers: { Origin: origin, 'X-Albik-Action': 'check-provider' } }); expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ price: 1.515 }); });
    it('rejects cross-origin mock probe', async () => { expect((await request('/provider/check', { method: 'POST', headers: { Origin: 'https://invalid.example', 'X-Albik-Action': 'check-provider' } })).status).toBe(403); });
});
