import { Api } from 'grammy';
import { MockStarsProvider } from '../../providers/mock/mock.provider';
import { createFulfillmentService } from './fulfillment.service';
import { isOrderJob, type OrderJob } from './order-job';
import { logOrderError } from './audit.service';

type ConsumerEnv = {
	DB: D1Database;
	BOT_TOKEN: string;
};

export async function consumeOrders(batch: MessageBatch<OrderJob>, env: ConsumerEnv) {
	const provider = new MockStarsProvider();

	const fulfillmentService = createFulfillmentService(env.DB, provider);

	const api = new Api(env.BOT_TOKEN);

	for (const message of batch.messages) {
        if (!isOrderJob(message.body)) {
            console.error('[Queue] Invalid test job discarded');
            message.ack();
            continue;
        }
        const { orderId, userId } = message.body;

		try {
			const order = await env.DB.prepare(
				`
                SELECT status FROM orders
                WHERE id = ? AND user_id = ?
            `,
			)
				.bind(orderId, userId)
				.first<{ status: string }>();

			if (order?.status !== 'test_paid') {
				message.ack();
				continue;
			}

            const outcome = await fulfillmentService.processTestOrder(orderId, userId);

            if (outcome === 'already_completed') {
                message.ack();
                continue;
            }
            if (outcome !== 'completed') {
				throw new Error('Order not completed');
			}

			message.ack();

			try {
				await api.sendMessage(
					userId,
					`✅ Тестовый заказ выполнен!\n\n` +
						`Номер: ${orderId.slice(0, 8)}\n\n` +
						`Оплата: успешно\n` +
						`Локальная симуляция: успешно\n\n` +
						`🧪 Реальные Stars не отправлены.`,
				);
			} catch {
				console.error('[Queue] Notification failed', orderId);

				await logOrderError(env.DB, orderId, 'notification_failed', 'Telegram notification failed');
			}
		} catch (error) {
			console.error('[Queue] Order failed:', orderId, error instanceof Error ? error.name : 'Unknown error');

			await logOrderError(env.DB, orderId, 'fulfillment_failed', 'Test order processing failed');

			message.retry();
		}
	}
}
