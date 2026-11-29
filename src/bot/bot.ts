import { Bot } from 'grammy';
import { registerUser } from '../modules/users/users.service';
import { createStarsService } from '../modules/stars/stars.service';
import { mainKeyboard } from './keyboards';
import { registerStarsHandlers } from './stars';
import { MockStarsProvider } from '../providers/mock/mock.provider';
import { createExchangeService } from '../modules/pricing/exchange.service';
import { createOrdersService } from '../modules/orders/orders.service';
import type { OrderJob } from '../modules/orders/order-job';
import { registerProfileHandlers } from './profile';
import { isTestUserAllowed } from '../modules/security/access.service';

export function createBot(
	token: string,
	database: D1Database,
	ordersQueue: Queue<OrderJob>,
	testUserId: string,
) {
	const bot = new Bot(token);

	bot.use(async (ctx, next) => {
		if (ctx.chat?.type !== 'private') {
			if (ctx.callbackQuery) {
				await ctx.answerCallbackQuery();
			}

			return;
		}

		const allowed = isTestUserAllowed(ctx.from?.id, testUserId);

		if (!allowed) {
			if (ctx.callbackQuery) {
				await ctx.answerCallbackQuery({
					text: 'Магазин находится в разработке.',
					show_alert: true,
				});
			} else if (ctx.message?.text === '/start') {
				await ctx.reply('🔒 Магазин находится в разработке.\n\n' + 'Доступ пока ограничен.');
			}

			return;
		}

		await next();
	});
	
	const service = createStarsService(database);

	const orderService = createOrdersService(database);

	const welcome = '✦ ALBIK STORE · DEMO\n\n' + 'Учебная платформа электронной торговли.\n' + 'Все цены и операции условные. Реальные Stars и деньги не используются.\n\n' + 'Выберите действие:';

	bot.command('start', async (ctx) => {
		if (ctx.chat.type !== 'private' || !ctx.from) return;

		await registerUser(database, ctx.from);
		await orderService.cancelDrafts(ctx.from.id);
		await service.clearSession(ctx.from.id);

		await ctx.reply(welcome, {
			reply_markup: mainKeyboard(),
		});
	});

	bot.callbackQuery('home', async (ctx) => {
		if (ctx.chat?.type !== 'private') return;
		await ctx.answerCallbackQuery();

		await orderService.cancelDrafts(ctx.from.id);
		await service.clearSession(ctx.from.id);

		await ctx.editMessageText(welcome, {
			reply_markup: mainKeyboard(),
		});
	});

	bot.callbackQuery('support', async (ctx) => {
		await ctx.answerCallbackQuery();
		await ctx.reply('ℹ️ Albik Store — учебный проект.\n\nПроверьте оформление заказа, имитацию оплаты и автоматическую обработку. Реальные деньги и Stars не используются.', { reply_markup: mainKeyboard() });
	});

	const provider = new MockStarsProvider();

	const exchange = createExchangeService();

	registerProfileHandlers(bot, database);

	registerStarsHandlers(bot, database, provider, exchange.getUsdtRate, ordersQueue);

	return bot;
}
