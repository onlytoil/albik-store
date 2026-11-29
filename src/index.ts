import { createOperationsApi } from './modules/operations/operations.routes';
import { runAdminAlerts } from './modules/operations/alerts.service';
import { createAdminApi } from './modules/admin/admin-v2.routes';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { webhookCallback } from 'grammy';
import { createBot } from './bot/bot';
import { consumeOrders } from './modules/orders/orders.consumer';
import type { OrderJob } from './modules/orders/order-job';
import { recoverOrders } from './modules/orders/recovery.service';
import { basicAuth } from 'hono/basic-auth';
import { createAdminService } from './modules/admin/admin.service';
import { getAnalytics } from './modules/admin/analytics.service';

type Bindings = {
	BOT_TOKEN: string;
	WEBHOOK_SECRET: string;
	DB: D1Database;
	ORDERS_QUEUE: Queue<OrderJob>;
	TEST_USER_ID: string;
	ADMIN_PASSWORD: string;
	ASSETS: Fetcher;
};

const app = new Hono<{ Bindings: Bindings }>();

app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    console.error('[Worker] Request failed:', error.name);
    return c.text('Internal Server Error', 500);
});

app.get('/admin', (c) => {
	return c.redirect('/admin/');
});

app.use('/admin/*', async (c, next) => {
	if (!c.env.ADMIN_PASSWORD || c.env.ADMIN_PASSWORD.length < 32) {
		return c.text('Admin unavailable', 503);
	}

	return basicAuth({
		username: 'admin',
		password: c.env.ADMIN_PASSWORD,
		realm: 'Albik Store Admin',
	})(c, async () => {
		await next();
		c.header('Cache-Control', 'no-store');
	});
});

app.route('/admin/api/v2', createAdminApi());
app.route('/admin/api/operations', createOperationsApi());

app.get('/admin/api/overview', async (c) => {
	const service = createAdminService(c.env.DB);

	const overview = await service.getOverview();

	return c.json(overview);
});

app.get('/admin/api/analytics', async (c) => {
	const days = Number(c.req.query('days') ?? '7');

	if (![7, 30, 90].includes(days)) {
		return c.json(
			{
				error: 'Invalid period',
			},
			400,
		);
	}

	const analytics = await getAnalytics(c.env.DB, days);

	return c.json(analytics);
});

app.get('/admin/', (c) => {
	const url = new URL('/index.html', c.req.url);

	return c.env.ASSETS.fetch(new Request(url));
});

app.get('/admin/assets/*', (c) => {
	const path = c.req.path.slice('/admin'.length);
	const url = new URL(path, c.req.url);

	return c.env.ASSETS.fetch(new Request(url));
});

app.get('/', (c) => {
	return c.json({
		name: 'Albik Store API',
		status: 'online',
		version: '1.0.0',
        mode: 'demo',
	});
});

app.post('/webhooks/telegram', async (c) => {
	if (!c.env.BOT_TOKEN || !c.env.WEBHOOK_SECRET) {
		return c.text('Service unavailable', 503);
	}

	if (!c.env.WEBHOOK_SECRET || c.req.header('X-Telegram-Bot-Api-Secret-Token') !== c.env.WEBHOOK_SECRET) {
		return c.text('Unauthorized', 401);
	}

	const bot = createBot(c.env.BOT_TOKEN, c.env.DB, c.env.ORDERS_QUEUE, c.env.TEST_USER_ID);

	return webhookCallback(bot, 'hono', {
		secretToken: c.env.WEBHOOK_SECRET,
	})(c);
});

export default {
    async fetch(request: Request, env: Bindings, ctx: ExecutionContext) {
        const response = await app.fetch(request, env, ctx);
        const path = new URL(request.url).pathname;
        if (path !== '/admin' && !path.startsWith('/admin/')) return response;
        const headers = new Headers(response.headers);
        headers.set('Cache-Control', 'no-store');
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('X-Frame-Options', 'DENY');
        headers.set('Referrer-Policy', 'no-referrer');
        headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
        return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
    },

	queue(batch: MessageBatch<OrderJob>, env: Bindings) {
		return consumeOrders(batch, env);
	},

	async scheduled(controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
		try { await recoverOrders(env.DB, env.ORDERS_QUEUE); }
        finally { await runAdminAlerts(env); }
	},
};
