import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import { applyD1Migrations } from 'cloudflare:test';
import { getOperations, saveOperations, validateOperations, StoreOrderUnavailable, DEFAULT_PACKAGES } from '../src/modules/operations/settings.service';
import { createOperationsApi } from '../src/modules/operations/operations.routes';
import { notifyAdmin } from '../src/modules/operations/alerts.service';
import { createOrdersService } from '../src/modules/orders/orders.service';
import { createTestPaymentService } from '../src/modules/payments/test-payment.service';
import { calculatePrice } from '../src/modules/pricing/pricing.service';
const local=env as unknown as {DB:D1Database;TEST_MIGRATIONS:Parameters<typeof applyD1Migrations>[1]};
const db=local.DB;
const api=createOperationsApi();const origin='https://example.com';const password='test-only-operations-password-123456';
const bindings={DB:db,ADMIN_PASSWORD:password};
const config={packages:[50,100,250],customEnabled:true,maintenance:false,alertsEnabled:true};
const uid=909001;
async function draft(q=100,source:'package'|'custom'='package'){
    await db.prepare('INSERT OR IGNORE INTO users(id,username,created_at,updated_at) VALUES(?,?,?,?)').bind(uid,'test_user',Date.now(),Date.now()).run();
    return createOrdersService(db).createDraft(uid,'test_user',q,calculatePrice(q*.01515,88.28),source);
}
function post(body:unknown, auth=true, source=origin){return api.fetch(new Request(origin+'/settings',{method:'POST',headers:{...(auth?{Authorization:'Basic '+btoa('admin:'+password)}:{}),Origin:source,'Content-Type':'application/json','X-Albik-Action':'save-test-operations'},body:JSON.stringify(body)}),bindings);}
beforeAll(async()=>{await applyD1Migrations(db,local.TEST_MIGRATIONS);});
afterEach(async()=>{await db.prepare('DELETE FROM store_operation_settings').run();});
describe('Store operations',()=>{
    it('loads default catalog',async()=>{const x=await getOperations(db);expect(x.version).toBe(0);expect(x.settings.packages).toEqual(DEFAULT_PACKAGES);expect(x.settings.maintenance).toBe(false);});
    it('rejects unauthorized reads and writes',async()=>{expect((await api.fetch(new Request(origin+'/settings'),bindings)).status).toBe(401);expect((await post({version:0,settings:config},false)).status).toBe(401);});
    it('rejects cross-origin writes',async()=>{expect((await post({version:0,settings:config},true,'https://invalid.example')).status).toBe(403);});
    it('validates packages and flags',async()=>{for(const packages of [[],[49],[10001],[50,50],[50.5],['100']])expect(validateOperations({...config,packages})).toBeNull();expect(validateOperations({...config,maintenance:1})).toBeNull();expect((await post({version:0,settings:{...config,packages:[49]}})).status).toBe(400);});
    it('saves only one concurrent version',async()=>{const v=(await getOperations(db)).version;const values=await Promise.all([saveOperations(db,v,config),saveOperations(db,v,{...config,maintenance:true})]);expect(values.filter(Boolean)).toHaveLength(1);expect((await post({version:v,settings:config})).status).toBe(409);});
    it('blocks new drafts during maintenance but honors existing quotes',async()=>{const old=await draft();await saveOperations(db,0,{...config,maintenance:true});await expect(draft()).rejects.toBeInstanceOf(StoreOrderUnavailable);const confirmed=await createOrdersService(db).confirmOrder(old.id,uid);expect(confirmed).not.toBeNull();expect(await createTestPaymentService(db).pay(old.id,uid)).toBe(true);});
    it('blocks removed packages without cancelling the previous draft',async()=>{const old=await draft();await saveOperations(db,0,{...config,packages:[50]});await expect(draft()).rejects.toBeInstanceOf(StoreOrderUnavailable);expect((await db.prepare('SELECT status FROM orders WHERE id=?').bind(old.id).first<{status:string}>())?.status).toBe('draft');expect((await draft(50)).quantity).toBe(50);});
    it('blocks custom orders when custom quantity is disabled',async()=>{await saveOperations(db,0,{...config,customEnabled:false});await expect(draft(123,'custom')).rejects.toBeInstanceOf(StoreOrderUnavailable);expect((await draft(100,'package')).quantity).toBe(100);});
    it('notifies error and stuck categories once per order',async()=>{const order=await draft();await createOrdersService(db).confirmOrder(order.id,uid);await createTestPaymentService(db).pay(order.id,uid);const now=Date.now();await db.prepare('UPDATE test_payments SET created_at=? WHERE order_id=?').bind(now-660000,order.id).run();await db.prepare("INSERT INTO order_events(order_id,event,detail,created_at) VALUES(?,'fulfillment_failed','test',?)").bind(order.id,now-1000).run();const sender=vi.fn(async (_text:string)=>{});await notifyAdmin(db,sender,now);expect(sender.mock.calls.filter(([s])=>s.includes(order.id))).toHaveLength(2);await notifyAdmin(db,sender,now+300000);expect(sender.mock.calls.filter(([s])=>s.includes(order.id))).toHaveLength(2);});
    it('does not send notifications when disabled',async()=>{await saveOperations(db,0,{...config,alertsEnabled:false});const sender=vi.fn(async (_text:string)=>{});expect(await notifyAdmin(db,sender)).toBe(0);expect(sender).not.toHaveBeenCalled();});
});
