import { getOperations, StoreOrderUnavailable } from '../modules/operations/settings.service';
import { getPricingSettings } from '../modules/pricing/settings.service';
import { Bot, GrammyError } from 'grammy';
import { createStarsService } from '../modules/stars/stars.service';
import { recipientKeyboard, quantityKeyboard, backKeyboard } from './keyboards';
import type { StarsProvider } from '../providers/stars.provider';
import { calculatePrice } from '../modules/pricing/pricing.service';
import { createOrdersService } from '../modules/orders/orders.service';
import { confirmOrderKeyboard } from './keyboards';
import { createTestPaymentService } from '../modules/payments/test-payment.service';
import { testPaymentKeyboard } from './keyboards';
import { retryOrderKeyboard } from './keyboards';
import type { OrderJob } from '../modules/orders/order-job';
import { createDispatchService } from '../modules/orders/dispatch.service';

export function registerStarsHandlers(
	bot: Bot,
	database: D1Database,
	provider: StarsProvider,
	getUsdtRate: () => Promise<number>,
	ordersQueue: Queue<OrderJob>,
) {
	const service = createStarsService(database);

	const orderService = createOrdersService(database);

	const paymentService = createTestPaymentService(database);

	const dispatchService = createDispatchService(database, ordersQueue);

	async function verifyRecipient(username: string) {
		try {
			const accepts = await provider.checkRecipient(username);

			return accepts ? null : '❌ Некорректный формат username.';
		} catch (error) {
			console.error('[Mock] Recipient validation failed:', error instanceof Error ? error.name : 'Unknown error');

			return '⚠️ Не удалось проверить получателя. Попробуйте позже.';
		}
	}

	async function getQuantityKeyboard() {
        const {settings} = await getOperations(database);
		try {
			const [price, rate] = await Promise.all([provider.getPrice(100), getUsdtRate()]);

			return quantityKeyboard(price / 100, rate, (await getPricingSettings(database)).pricing, settings.packages, settings.customEnabled);
		} catch {
			return quantityKeyboard(undefined, undefined, undefined, settings.packages, settings.customEnabled);
		}
	}

	async function getQuote(quantity: number) {
		try {
			const [price, rate] = await Promise.all([provider.getPrice(quantity), getUsdtRate()]);

			return calculatePrice(price, rate, (await getPricingSettings(database)).pricing);
		} catch {
			console.error('[Pricing] Quote unavailable');
			return null;
		}
	}

    bot.use(async (ctx,next) => {
        const callback=ctx.callbackQuery?.data;
        const text=ctx.message?.text;
        if (callback === 'buy_stars' || callback?.startsWith('stars:') || (text && !text.startsWith('/'))) {
            try {
                if ((await getOperations(database)).settings.maintenance) {
                    if (ctx.callbackQuery) await ctx.answerCallbackQuery({text:'Магазин на обслуживании. Новые заказы временно недоступны.',show_alert:true});
                    else await ctx.reply('🛠 Магазин на обслуживании. Новые заказы временно недоступны.');
                    return;
                }
            } catch {
                if (ctx.callbackQuery) await ctx.answerCallbackQuery({text:'Настройки магазина недоступны. Попробуйте позже.',show_alert:true});
                else await ctx.reply('⚠️ Настройки магазина недоступны. Попробуйте позже.');
                return;
            }
        }
        await next();
    });

	bot.callbackQuery(/^order:(testpay|testretry):([a-f0-9-]{36})$/, async (ctx) => {
		if (ctx.chat?.type !== 'private') return;

		await ctx.answerCallbackQuery();

		const action = ctx.match[1];
		const orderId = ctx.match[2];
		const userId = ctx.from.id;

		if (action === 'testpay') {
			await paymentService.pay(orderId, userId);
		}

		const order = await database
			.prepare(
				`
            SELECT o.status
            FROM orders o
            JOIN test_payments p
                ON p.order_id = o.id
            WHERE o.id = ? AND o.user_id = ?
        `,
			)
			.bind(orderId, userId)
			.first<{ status: string }>();

		if (order?.status === 'test_completed') {
			await ctx.reply('✅ Тестовый заказ уже выполнен.');
			return;
		}

		if (order?.status !== 'test_paid') {
			await ctx.reply('⚠️ Заказ не оплачен, просрочен ' + 'или недоступен.');
			return;
		}

		try {
			const queued = await dispatchService.dispatch(orderId, userId);

			if (!queued) {
				await ctx.reply('Заказ уже обрабатывается ' + 'или требует ручной проверки.');

				return;
			}
		} catch {
			await ctx.reply(
				'⚠️ Не удалось отправить заказ в очередь.\n\n' + 'Тестовая оплата сохранена. ' + 'Система попробует восстановить заказ.',
				{
					reply_markup: retryOrderKeyboard(orderId),
				},
			);

			return;
		}

		try {
			await ctx.editMessageText(
				`⏳ Заказ обрабатывается\n\n` +
					`Номер: ${orderId.slice(0, 8)}\n\n` +
					`✅ Тестовая оплата принята.\n` +
					`Ожидаем локальную симуляцию исполнения.\n\n` +
					`Мы уведомим вас о результате.`,
				{
					reply_markup: retryOrderKeyboard(orderId),
				},
			);
		} catch (error) {
			if (error instanceof GrammyError && error.error_code === 400 && error.description.includes('message is not modified')) {
				return;
			}

			throw error;
		}
	});

	bot.callbackQuery(/^order:confirm:([a-f0-9-]{36})$/, async (ctx) => {
		if (ctx.chat?.type !== 'private') return;

		await ctx.answerCallbackQuery();

		const orderId = ctx.match[1];

		const order = await orderService.confirmOrder(orderId, ctx.from.id);

		if (!order) {
			await ctx.reply('⚠️ Заказ устарел, отменён ' + 'или уже подтверждён.');

			return;
		}

		await ctx.editMessageText(
			`✅ Заказ подтверждён!\n\n` +
				`Номер: ${order.id.slice(0, 8)}\n` +
				`Получатель: @${order.recipient}\n` +
				`Количество: ${order.quantity} Stars\n` +
				`Условная сумма: ${order.priceKopecks / 100} ₽\n\n` +
				`🧪 Демо-режим. Деньги не списываются.`,
			{
				reply_markup: testPaymentKeyboard(order.id),
			},
		);
	});

	bot.callbackQuery('buy_stars', async (ctx) => {
		if (ctx.chat?.type !== 'private') return;

		await ctx.answerCallbackQuery();

		await orderService.cancelDrafts(ctx.from.id);

		await service.setSession(ctx.from.id, 'recipient');

		await ctx.editMessageText('⭐ Демо-заказ Telegram Stars\n\n' + 'Выберите условного получателя. Ничего не отправляется.', { reply_markup: recipientKeyboard() });
	});

	bot.callbackQuery('stars:self', async (ctx) => {
		if (ctx.chat?.type !== 'private') return;
		await ctx.answerCallbackQuery();

		if (!ctx.from.username) {
			await service.setSession(ctx.from.id, 'username');

			await ctx.editMessageText('У вас не указан username.\n\n' + 'Введите username получателя:', { reply_markup: backKeyboard() });

			return;
		}

		const recipient = ctx.from.username;

		const error = await verifyRecipient(recipient);

		if (error) {
			await ctx.reply(error);
			return;
		}

		await service.setSession(ctx.from.id, 'quantity', recipient);

		await ctx.editMessageText(`⭐ Выберите количество Stars\n\n` + `Получатель: @${recipient}`, {
			reply_markup: await getQuantityKeyboard(),
		});
	});

	bot.callbackQuery('stars:friend', async (ctx) => {
		if (ctx.chat?.type !== 'private') return;
		await ctx.answerCallbackQuery();

		await service.setSession(ctx.from.id, 'username');

		await ctx.editMessageText('🎁 Введите username получателя:\n\n' + 'Например: @demo_user (формат проверяется локально, аккаунт не проверяется)', { reply_markup: backKeyboard() });
	});

	bot.callbackQuery(/^stars:qty:(\d+)$/, async (ctx) => {
		if (ctx.chat?.type !== 'private') return;

		await ctx.answerCallbackQuery();

		const quantity = Number(ctx.match[1]);
		const session = await service.getSession(ctx.from.id);

		if (session?.stage !== 'quantity' || !session.recipient) return;
        if (!(await getOperations(database)).settings.packages.includes(quantity)) { await ctx.reply('Этот пакет больше недоступен. Выберите актуальное количество.', {reply_markup:await getQuantityKeyboard()}); return; }

		const pricing = await getQuote(quantity);

		if (pricing === null) {
			await ctx.reply('⚠️ Не удалось получить стоимость. ' + 'Попробуйте позже.');

			return;
		}

		const order = await orderService.createDraft(ctx.from.id, session.recipient, quantity, pricing, 'package').catch(async error => {
                if (!(error instanceof StoreOrderUnavailable)) throw error;
                await ctx.reply('⚠️ Приём новых заказов или выбранное количество сейчас недоступны. Начните покупку заново.', {reply_markup:backKeyboard()});
                return null;
            });
            if (!order) return;

		await service.setSession(ctx.from.id, 'review', session.recipient, quantity);

		await ctx.editMessageText(
			`⭐ Подтверждение заказа\n\n` +
				`Получатель: @${session.recipient}\n` +
				`Количество: ${quantity} Stars\n\n` +
				`Стоимость: ${pricing.finalPrice} ₽\n\n` +
				`⏳ Цена действительна 5 минут.\n` +
				`🧪 Демо-режим.`,
			{ reply_markup: confirmOrderKeyboard(order.id) },
		);
	});

	bot.callbackQuery('stars:custom', async (ctx) => {
		if (ctx.chat?.type !== 'private') return;
		await ctx.answerCallbackQuery();

		const session = await service.getSession(ctx.from.id);

		if (session?.stage !== 'quantity' || !session.recipient) {
			return;
		}

		if (!(await getOperations(database)).settings.customEnabled) { await ctx.reply('Ввод своего количества отключён.', {reply_markup:await getQuantityKeyboard()}); return; }
		await service.setSession(ctx.from.id, 'custom', session.recipient);

		await ctx.editMessageText('Введите количество звёзд от 50 до 10 000:', { reply_markup: backKeyboard() });
	});

	bot.on('message:text', async (ctx) => {
		if (ctx.chat.type !== 'private' || !ctx.from) return;

		const value = ctx.message.text.trim();

		if (value.startsWith('/')) return;

		const session = await service.getSession(ctx.from.id);

		if (!session) return;

		if (session.stage === 'username') {
			const username = value.replace(/^@/, '');

			if (!/^[a-zA-Z0-9][a-zA-Z0-9_]{3,30}[a-zA-Z0-9]$/.test(username)) {
				await ctx.reply('❌ Введите корректный username.');
				return;
			}

			const error = await verifyRecipient(username);

			if (error) {
				await ctx.reply(error);
				return;
			}

			await service.setSession(ctx.from.id, 'quantity', username);

			await ctx.reply(`⭐ Выберите количество Stars\n\n` + `Получатель: @${username}`, { reply_markup: await getQuantityKeyboard() });
		}

		if (session.stage === 'custom' && session.recipient) {
            if (!(await getOperations(database)).settings.customEnabled) { await service.setSession(ctx.from.id,'quantity',session.recipient); await ctx.reply('Ввод своего количества отключён.',{reply_markup:await getQuantityKeyboard()}); return; }
			const quantity = Number(value);

			if (!/^\d+$/.test(value) || !Number.isSafeInteger(quantity) || quantity < 50 || quantity > 10000) {
				await ctx.reply('❌ Введите целое число от 50 до 10 000.');
				return;
			}

			const pricing = await getQuote(quantity);

			if (pricing === null) {
				await ctx.reply('⚠️ Не удалось получить стоимость. ' + 'Попробуйте позже.');

				return;
			}

			const order = await orderService.createDraft(ctx.from.id, session.recipient, quantity, pricing, 'custom').catch(async error => {
                if (!(error instanceof StoreOrderUnavailable)) throw error;
                await ctx.reply('⚠️ Приём новых заказов или выбранное количество сейчас недоступны. Начните покупку заново.', {reply_markup:backKeyboard()});
                return null;
            });
            if (!order) return;

			await service.setSession(ctx.from.id, 'review', session.recipient, quantity);

			await ctx.reply(
				`⭐ Подтверждение заказа\n\n` +
					`Получатель: @${session.recipient}\n` +
					`Количество: ${quantity} Stars\n\n` +
					`Стоимость: ${pricing.finalPrice} ₽\n\n` +
					`⏳ Цена действительна 5 минут.\n` +
					`🧪 Демо-режим.`,
				{ reply_markup: confirmOrderKeyboard(order.id) },
			);
		}
	});
}
