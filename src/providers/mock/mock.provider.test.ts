import { describe, it, expect, vi } from 'vitest';
import { MockStarsProvider, DEMO_USDT_RATE } from './mock.provider';
import { createExchangeService } from '../../modules/pricing/exchange.service';

const provider = new MockStarsProvider();
describe('Offline demo provider', () => {
    it('accepts valid username syntax only', async () => {
        expect(await provider.checkRecipient('@demo_user')).toBe(true);
        expect(await provider.checkRecipient('a!')).toBe(false);
    });
    it('uses exact deterministic fixture prices', async () => {
        expect(await provider.getPrice(100)).toBe(1.515);
        expect(await provider.getPrice(10000)).toBe(151.5);
    });
    it('rejects invalid quantities', async () => {
        for (const quantity of [49, 10001, 50.5, NaN, Infinity]) {
            await expect(provider.getPrice(quantity)).rejects.toThrow();
        }
    });
    it('rejects invalid demo order data', async () => {
        await expect(provider.testOrder('', 'demo_user', 100)).rejects.toThrow();
        await expect(provider.testOrder('demo-1', '!', 100)).rejects.toThrow();
    });
    it('quotes and fulfills without fetch', async () => {
        const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network disabled'));
        try {
            expect(await provider.testOrder('demo-1', 'demo_user', 100)).toEqual({priceUsdt: 1.515});
            expect(await createExchangeService().getUsdtRate()).toBe(DEMO_USDT_RATE);
            expect(spy).not.toHaveBeenCalled();
        } finally { spy.mockRestore(); }
    });
});
