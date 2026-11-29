import { beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import { applyD1Migrations, createExecutionContext } from 'cloudflare:test';
import worker from '../src/index';
import { createOrdersService } from '../src/modules/orders/orders.service';
import { createTestPaymentService } from '../src/modules/payments/test-payment.service';
import { createDispatchService } from '../src/modules/orders/dispatch.service';
import { createFulfillmentService } from '../src/modules/orders/fulfillment.service';
import { recoverOrders } from '../src/modules/orders/recovery.service';
import { isOrderJob, type OrderJob } from '../src/modules/orders/order-job';
import { calculatePrice } from '../src/modules/pricing/pricing.service';
import { previewPrice } from '../admin/src/pricing-preview';

const local = env as unknown as {DB:D1Database; TEST_MIGRATIONS:Parameters<typeof applyD1Migrations>[1]};
const db = local.DB;
const uid = 919191919;
const orders = createOrdersService(db);
const payments = createTestPaymentService(db);
const mockQueue = () => ({send:vi.fn(async (_job:OrderJob)=>{})});
const mockProvider = () => ({checkRecipient:vi.fn(async (_name:string)=>true),getPrice:vi.fn(async (_qty:number)=>1.515),testOrder:vi.fn(async (_id:string,_name:string,_qty:number)=>({priceUsdt:1.515}))});
async function makeOrder(paid=false) {
    const now=Date.now();
    await db.prepare('INSERT OR IGNORE INTO users(id,username,created_at,updated_at) VALUES(?,?,?,?)').bind(uid,'audit_fixture',now,now).run();
    const order=await orders.createDraft(uid,'audit_fixture',100,calculatePrice(1.515,88.28));
    if (paid) {
        expect(await orders.confirmOrder(order.id,uid)).not.toBeNull();
        expect(await payments.pay(order.id,uid)).toBe(true);
    }
    return order;
}
async function state(id:string) {
    return db.prepare('SELECT status,test_dispatch_count AS count,test_lock_token AS lock FROM orders WHERE id=?').bind(id).first<{status:string;count:number;lock:string|null}>();
}
beforeAll(async()=>{await applyD1Migrations(db,local.TEST_MIGRATIONS);});

describe('Audit hardening',()=>{
    it('rejects invalid pricing settings even outside the admin API',()=>{
        expect(()=>calculatePrice(1.515,88.28,{minUsdtRate:88.28,markupPercent:0,paymentFeePercent:100})).toThrow();
    });
    it('rejects prices that cannot be stored as safe integer cents',()=>{
        expect(()=>calculatePrice(Number.MAX_VALUE,88.28)).toThrow();
    });
    it('does not lose kopecks because of conservative rounding',()=>{
        const p=calculatePrice(.0097,100,{minUsdtRate:100,markupPercent:0,paymentFeePercent:3});
        expect(p.finalPrice*100-Math.ceil(p.costRub*100)-Math.ceil(p.fee*100)).toBeGreaterThanOrEqual(0);
        expect(previewPrice(.0097,100,100,0,3)?.price).toBe(p.finalPrice);
    });
    it('validates the runtime queue message',()=>{
        expect(isOrderJob(null)).toBe(false);
        expect(isOrderJob({orderId:'invalid',userId:uid})).toBe(false);
        expect(isOrderJob({orderId:crypto.randomUUID(),userId:-1})).toBe(false);
        expect(isOrderJob({orderId:crypto.randomUUID(),userId:uid})).toBe(true);
    });
    it('does not spend a dispatch attempt on an active lock',async()=>{
        const order=await makeOrder(true);
        await db.prepare('UPDATE orders SET test_lock_token=?,test_lock_until=? WHERE id=?').bind('busy',Date.now()+60000,order.id).run();
        const queue=mockQueue();
        expect(await createDispatchService(db,queue as unknown as Queue<OrderJob>).dispatch(order.id,uid)).toBe(false);
        expect(queue.send).not.toHaveBeenCalled();
        expect((await state(order.id))?.count).toBe(0);
    });
    it('recovers an expired lock and does not dispatch twice within the cooldown',async()=>{
        const order=await makeOrder(true);
        await db.prepare('UPDATE orders SET test_lock_token=?,test_lock_until=? WHERE id=?').bind('old',Date.now()-1000,order.id).run();
        const queue=mockQueue();const dispatch=createDispatchService(db,queue as unknown as Queue<OrderJob>);
        const result=await Promise.all([dispatch.dispatch(order.id,uid),dispatch.dispatch(order.id,uid)]);
        expect(result.filter(Boolean)).toHaveLength(1);expect(queue.send).toHaveBeenCalledTimes(1);
    });
    it('expires only unpaid quotes during recovery and logs the status change',async()=>{
        const draft=await makeOrder();
        // create the paid order for the same user only after confirming the first draft
        expect(await orders.confirmOrder(draft.id,uid)).not.toBeNull();
        const paid=await makeOrder(true);
        await db.prepare('UPDATE orders SET expires_at=? WHERE id IN (?,?)').bind(Date.now()-1000,draft.id,paid.id).run();
        const queue=mockQueue();await recoverOrders(db,queue as unknown as Queue<OrderJob>);
        expect((await state(draft.id))?.status).toBe('expired');
        expect((await state(paid.id))?.status).toBe('test_paid');
        const log=await db.prepare("SELECT id FROM order_events WHERE order_id=? AND new_status='expired'").bind(draft.id).first();expect(log).not.toBeNull();
    });
    it('distinguishes completed work from an already completed order',async()=>{
        const order=await makeOrder(true);const provider=mockProvider();const service=createFulfillmentService(db,provider);
        expect(await service.processTestOrder(order.id,uid)).toBe('completed');
        expect(await service.processTestOrder(order.id,uid)).toBe('already_completed');
        expect(provider.testOrder).toHaveBeenCalledTimes(1);
    });
    it('releases the lock when the supplier returns an unsafe price',async()=>{
        const order=await makeOrder(true);const provider=mockProvider();provider.testOrder.mockResolvedValue({priceUsdt:Number.MAX_VALUE});
        const service=createFulfillmentService(db,provider);
        await expect(service.processTestOrder(order.id,uid)).rejects.toThrow();
        expect(await state(order.id)).toMatchObject({status:'test_paid',lock:null});
        expect(await db.prepare('SELECT order_id FROM test_supplier_orders WHERE order_id=?').bind(order.id).first()).toBeNull();
    });
    it('preserves the authentication challenge and disables caching in the mounted API',async()=>{
        const bindings={...env,ADMIN_PASSWORD:'audit-test-only-password-123456789'} as Parameters<typeof worker.fetch>[1];
        const response=await worker.fetch(new Request('https://example.com/admin/api/v2/overview'),bindings,createExecutionContext());
        expect(response.status).toBe(401);
        expect(response.headers.get('WWW-Authenticate')).toContain('Basic');
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    });
    it('creates the new recovery and analytics indexes',async()=>{
        const {results}=await db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all<{name:string}>();
        expect(results.map(r=>r.name)).toEqual(expect.arrayContaining(['orders_status_dispatch_idx','orders_status_expiry_idx','test_payments_created_idx','order_events_type_created_idx']));
    });
});
