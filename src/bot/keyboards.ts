import { DEFAULT_PACKAGES } from '../modules/operations/settings.service';
import type { PricingParameters } from '../modules/pricing/settings.service';
import { InlineKeyboard } from 'grammy';
import { calculatePrice } from '../modules/pricing/pricing.service';

export const packages = DEFAULT_PACKAGES;

export function mainKeyboard() {
	return new InlineKeyboard().text('⭐ Демо-заказ Stars', 'buy_stars').row().text('👤 Профиль', 'profile').text('ℹ️ О проекте', 'support');
}

export function recipientKeyboard() {
	return new InlineKeyboard().text('👤 Себе', 'stars:self').text('🎁 Другу', 'stars:friend').row().text('◀ Назад', 'home');
}

export function quantityKeyboard(estimatedUnitPrice?: number, marketRate?: number, settings?: PricingParameters, availablePackages: number[] = packages, customEnabled = true) {
	const keyboard = new InlineKeyboard();

	availablePackages.forEach((quantity, index) => {
		const price =
			estimatedUnitPrice === undefined || marketRate === undefined
				? null
				: calculatePrice(estimatedUnitPrice * quantity, marketRate, settings).finalPrice;

		const label = price === null ? `⭐ ${quantity}` : `⭐ ${quantity} — ~${price} ₽`;

		keyboard.text(label, `stars:qty:${quantity}`);

		if (index % 2 === 1) keyboard.row();
	});

	if (availablePackages.length % 2 === 1) keyboard.row();
	if (customEnabled) keyboard.text('✏️ Ввести своё количество', 'stars:custom').row();
	return keyboard.text('◀ Назад', 'buy_stars');
}

export function backKeyboard() {
	return new InlineKeyboard().text('◀ Назад', 'buy_stars');
}

export function confirmOrderKeyboard(orderId: string) {
	return new InlineKeyboard().text('✅ Подтвердить заказ', `order:confirm:${orderId}`).row().text('◀ Назад', 'buy_stars');
}

export function testPaymentKeyboard(orderId: string) {
	return new InlineKeyboard().text('🧪 Имитировать оплату', `order:testpay:${orderId}`).row().text('🏠 Главное меню', 'home');
}

export function retryOrderKeyboard(orderId: string) {
	return new InlineKeyboard().text('🔄 Повторить проверку', `order:testretry:${orderId}`).row().text('🏠 Главное меню', 'home');
}

export function profileKeyboard() {
	return new InlineKeyboard().text('📋 История покупок', 'history:0').row().text('◀ Главное меню', 'home');
}

export function historyKeyboard(page: number, hasNext: boolean) {
	const keyboard = new InlineKeyboard();

	if (page > 0) {
		keyboard.text('◀', `history:${page - 1}`);
	}

	keyboard.text(`${page + 1}`, 'noop');

	if (hasNext) {
		keyboard.text('▶', `history:${page + 1}`);
	}

	return keyboard.row().text('◀ Профиль', 'profile');
}
