import { validatePricing, type PricingParameters } from './settings.service';
import { pricingConfig } from "../../config/pricing";

export function calculatePrice(
    costUsdt: number,
    marketRate: number, settings: PricingParameters = pricingConfig
) {
    if (
        !Number.isFinite(costUsdt) ||
        costUsdt <= 0 ||
        !Number.isFinite(marketRate) ||
        marketRate <= 0
    ) {
        throw new Error("Invalid pricing data");
    }

    if (!validatePricing(settings)) throw new Error("Invalid pricing settings");

    const {
        minUsdtRate,
        markupPercent,
        paymentFeePercent,
    } = settings;

    const usdtRate = Math.max(
        marketRate,
        minUsdtRate
    );

    const costRub = costUsdt * usdtRate;
    const markup = markupPercent / 100;
    const paymentFee = paymentFeePercent / 100;

    let finalPrice = Math.ceil(
        costRub * (1 + markup) / (1 - paymentFee)
    );
    const costMicros = Math.round(costUsdt * 1_000_000);
    const costKopecks = Math.ceil(costRub * 100);
    if (!Number.isSafeInteger(costMicros) || costMicros < 1 ||
        !Number.isSafeInteger(costKopecks) || costKopecks < 1 ||
        !Number.isSafeInteger(finalPrice * 100) || finalPrice < 1) {
        throw new Error("Pricing exceeds safe limits");
    }
    // Match the conservative rounding used when storing an order in D1.
    if (costKopecks + Math.ceil(finalPrice * paymentFee * 100) > finalPrice * 100) {
        finalPrice += 1;
    }
    const fee = finalPrice * paymentFee;
    if (!Number.isSafeInteger(finalPrice * 100) || !Number.isSafeInteger(Math.ceil(fee * 100))) {
        throw new Error("Pricing exceeds safe limits");
    }

    return {
        costUsdt,
        marketRate,
        usdtRate,
        costRub,
        finalPrice,
        fee,
        profit: finalPrice - costRub - fee,
    };
}