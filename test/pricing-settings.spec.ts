import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { applyD1Migrations } from 'cloudflare:test';
import { createAdminApi } from '../src/modules/admin/admin-v2.routes';
import { getPricingSettings, savePricingSettings, validatePricing } from '../src/modules/pricing/settings.service';
import { calculatePrice } from '../src/modules/pricing/pricing.service';
import { pricingConfig } from '../src/config/pricing';
import type { OrderJob } from '../src/modules/orders/order-job';
const local = env as unknown as { DB:D1Database; TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1]; ORDERS_QUEUE: Queue<OrderJob> };
const api = createAdminApi();
const password = 'test-only-pricing-settings-password-123';
const bindings = { DB:local.DB, ADMIN_PASSWORD:password, ORDERS_QUEUE:local.ORDERS_QUEUE };
const origin='https://example.com';
const pricing={ minUsdtRate:88.28, markupPercent:10, paymentFeePercent:3 };
function post(body:unknown, auth=true, source=origin) {
    return api.fetch(new Request(origin+'/settings',{method:'POST',headers:{...(auth?{Authorization:'Basic '+btoa('admin:'+password)}:{}),Origin:source,'Content-Type':'application/json','X-Albik-Action':'save-test-pricing'},body:JSON.stringify(body)}),bindings);
}
beforeAll(async()=>{await applyD1Migrations(local.DB,local.TEST_MIGRATIONS);});
describe('Dynamic test pricing',()=>{
    it('uses defaults before first save', async()=>{const s=await getPricingSettings(local.DB); expect(s.version).toBe(0);expect(s.pricing).toEqual(pricingConfig);});
    it('rejects unauthenticated writes',async()=>{expect((await post({version:0,pricing},false)).status).toBe(401);});
    it('rejects cross-origin writes',async()=>{expect((await post({version:0,pricing},true,'https://invalid.example')).status).toBe(403);});
    it('rejects invalid values',async()=>{expect(validatePricing({...pricing,paymentFeePercent:100})).toBeNull();expect(validatePricing({...pricing,markupPercent:-1})).toBeNull();expect(validatePricing({...pricing,minUsdtRate:0})).toBeNull();expect((await post({version:0,pricing:{...pricing,markupPercent:101}})).status).toBe(400);});
    it('saves and reads settings and changes the quote',async()=>{const old=await getPricingSettings(local.DB);const r=await post({version:old.version,pricing});expect(r.status).toBe(200);const updated=await getPricingSettings(local.DB);expect(updated.pricing).toEqual(pricing);expect(updated.version).toBeGreaterThan(old.version);expect(calculatePrice(1.515,88.28,updated.pricing).finalPrice).toBe(152);});
    it('rejects a stale revision and keeps existing settings',async()=>{const old=await getPricingSettings(local.DB);const first=await savePricingSettings(local.DB,old.version,pricing);expect(first).not.toBeNull();expect((await post({version:old.version,pricing:{...pricing,markupPercent:20}})).status).toBe(409);expect((await getPricingSettings(local.DB)).pricing).toEqual(pricing);});
    it('only accepts one of two concurrent saves',async()=>{const old=await getPricingSettings(local.DB);const results=await Promise.all([savePricingSettings(local.DB,old.version,pricing),savePricingSettings(local.DB,old.version,{...pricing,markupPercent:20})]);expect(results.filter(Boolean)).toHaveLength(1);});
});
