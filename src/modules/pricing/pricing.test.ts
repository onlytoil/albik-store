import { describe, it, expect } from "vitest";
import { calculatePrice } from "./pricing.service";

describe("calculatePrice", () => {
    it("calculates the price of 50 Stars", () => {
        const result = calculatePrice(0.7575, 88.28);

        expect(result.finalPrice).toBe(69);
    });

    it("calculates the price of 100 Stars", () => {
        const result = calculatePrice(1.515, 88.28);

        expect(result.finalPrice).toBe(138);
    });

    it("calculates the price of 1000 Stars", () => {
        const result = calculatePrice(15.15, 88.28);

        expect(result.finalPrice).toBe(1379);
    });

    it("uses the minimum USDT rate", () => {
        const result = calculatePrice(1.515, 80);

        expect(result.usdtRate).toBe(88.28);
    });

    it("uses the market rate when it is higher", () => {
        const result = calculatePrice(1.515, 100);

        expect(result.usdtRate).toBe(100);
        expect(result.finalPrice).toBe(157);
    });

    it("covers purchase cost and payment fee", () => {
        const result = calculatePrice(1.515, 88.28);

        expect(result.profit).toBeGreaterThanOrEqual(0);
    });

    it("rejects a negative purchase cost", () => {
        expect(() => {
            calculatePrice(-1, 88.28);
        }).toThrow();
    });

    it("rejects a zero exchange rate", () => {
        expect(() => {
            calculatePrice(1.515, 0);
        }).toThrow();
    });

    it("rejects invalid numeric values", () => {
        expect(() => {
            calculatePrice(NaN, 88.28);
        }).toThrow();
    });
});