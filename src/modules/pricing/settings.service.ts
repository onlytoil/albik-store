import { pricingConfig } from '../../config/pricing';

export type PricingParameters = {
    minUsdtRate: number;
    markupPercent: number;
    paymentFeePercent: number;
};
export type PricingSnapshot = {
    version: number;
    updatedAt: number | null;
    pricing: PricingParameters;
};
type Row = PricingParameters & { version: number; updatedAt: number };

function bounded(value: unknown, min: number, max: number): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;
}
export function validatePricing(value: unknown): PricingParameters | null {
    if (!value || typeof value !== 'object') return null;
    const p = value as Record<string, unknown>;
    if (!bounded(p.minUsdtRate, 1, 1000) || !bounded(p.markupPercent, 0, 100) || !bounded(p.paymentFeePercent, 0, 30)) return null;
    return { minUsdtRate: p.minUsdtRate, markupPercent: p.markupPercent, paymentFeePercent: p.paymentFeePercent };
}
function snapshot(row: Row): PricingSnapshot {
    const pricing = validatePricing(row);
    if (!pricing) throw new Error('Invalid stored pricing settings');
    return { version: row.version, updatedAt: row.updatedAt, pricing };
}
const columns = 'id AS version, min_usdt_rate AS minUsdtRate, markup_percent AS markupPercent, payment_fee_percent AS paymentFeePercent, created_at AS updatedAt';
export async function getPricingSettings(db: D1Database): Promise<PricingSnapshot> {
    const row = await db.prepare(`SELECT ${columns} FROM pricing_settings_history ORDER BY id DESC LIMIT 1`).first<Row>();
    if (row) return snapshot(row);
    const pricing = validatePricing(pricingConfig);
    if (!pricing) throw new Error('Invalid default pricing settings');
    return { version: 0, updatedAt: null, pricing };
}
export async function getPricingHistory(db: D1Database): Promise<PricingSnapshot[]> {
    const { results } = await db.prepare(`SELECT ${columns} FROM pricing_settings_history ORDER BY id DESC LIMIT 20`).all<Row>();
    return results.map(snapshot);
}
// Atomic compare-and-insert. Each saved version is also the audit record.
export async function savePricingSettings(db: D1Database, expectedVersion: number, input: PricingParameters): Promise<PricingSnapshot | null> {
    const p = validatePricing(input);
    if (!p || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw new Error('Invalid pricing settings');
    const row = await db.prepare(`INSERT INTO pricing_settings_history(min_usdt_rate,markup_percent,payment_fee_percent,created_at)
        SELECT ?,?,?,? WHERE COALESCE((SELECT MAX(id) FROM pricing_settings_history),0)=?
        RETURNING ${columns}`).bind(p.minUsdtRate,p.markupPercent,p.paymentFeePercent,Date.now(),expectedVersion).first<Row>();
    return row ? snapshot(row) : null;
}
