import type { StarsProvider } from '../stars.provider';

// Fictional fixture: no credentials, network calls or financial operations.
export const DEMO_UNIT_PRICE_USDT = 0.01515;
export const DEMO_USDT_RATE = 88.28;
const usernamePattern = /^[a-zA-Z0-9][a-zA-Z0-9_]{3,30}[a-zA-Z0-9]$/;

export class MockStarsProvider implements StarsProvider {
    async checkRecipient(username: string): Promise<boolean> {
        return typeof username === 'string' && usernamePattern.test(username.replace(/^@/, ''));
    }

    async getPrice(quantity: number): Promise<number> {
        if (!Number.isSafeInteger(quantity) || quantity < 50 || quantity > 10000) {
            throw new Error('Invalid demo quantity');
        }
        return quantity * 15150 / 1_000_000;
    }

    async testOrder(orderId: string, username: string, quantity: number): Promise<{ priceUsdt: number }> {
        if (!orderId || !(await this.checkRecipient(username))) throw new Error('Invalid demo order');
        return { priceUsdt: await this.getPrice(quantity) };
    }
}
