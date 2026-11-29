import { DEMO_USDT_RATE } from '../../providers/mock/mock.provider';

export function createExchangeService() {
    return {
        async getUsdtRate(): Promise<number> {
            return DEMO_USDT_RATE;
        },
    };
}
