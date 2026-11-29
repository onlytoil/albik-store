import { getOperations } from './settings.service';
const RETRY_MS=5*60*1000;
const STUCK_MS=10*60*1000;
const RECENT_MS=60*60*1000;
type Candidate={orderId:string;kind:'processing_error'|'stuck';status:string};
export type AlertSender=(text:string)=>Promise<void>;
// One delivery record per order/category. Failed attempts are throttled and bounded.
export async function notifyAdmin(db:D1Database,send:AlertSender,now=Date.now()) {
    if (!(await getOperations(db)).settings.alertsEnabled) return 0;
    const {results}=await db.prepare(`WITH candidates AS (
        SELECT o.id AS orderId, 'processing_error' AS kind, o.status, MIN(e.created_at) AS since
        FROM order_events e JOIN orders o ON o.id=e.order_id
        WHERE e.event IN ('dispatch_failed','fulfillment_failed') AND e.created_at>=? GROUP BY o.id,o.status
        UNION ALL
        SELECT o.id, 'stuck', o.status, p.created_at
        FROM orders o JOIN test_payments p ON p.order_id=o.id
        WHERE o.status='test_paid' AND p.created_at<=?
    ) SELECT c.orderId,c.kind,c.status FROM candidates c
    LEFT JOIN store_alert_deliveries a ON a.order_id=c.orderId AND a.kind=c.kind
    WHERE a.order_id IS NULL OR (a.sent_at IS NULL AND a.attempts<3 AND a.last_attempt_at<=?)
    ORDER BY c.since,c.orderId,c.kind LIMIT 5`).bind(now-RECENT_MS,now-STUCK_MS,now-RETRY_MS).all<Candidate>();
    let sent=0;
    for (const row of results) {
        const claim=await db.prepare(`INSERT INTO store_alert_deliveries(order_id,kind,attempts,last_attempt_at)
          VALUES(?,?,1,?) ON CONFLICT(order_id,kind) DO UPDATE SET attempts=attempts+1,last_attempt_at=excluded.last_attempt_at
          WHERE sent_at IS NULL AND attempts<3 AND last_attempt_at<=? RETURNING attempts`)
          .bind(row.orderId,row.kind,now,now-RETRY_MS).first<{attempts:number}>();
        if (!claim) continue;
        const title=row.kind==='stuck' ? '⏳ Тестовый заказ ожидает обработки более 10 минут' : '⚠️ Зафиксирована ошибка тестовой обработки заказа';
        try {
            await send(`${title}\n\nЗаказ: ${row.orderId}\nСтатус на момент проверки: ${row.status}\n\nПроверь раздел «Заказы» и журнал Albik Store. Реальные платежи отключены.`);
            await db.prepare(`UPDATE store_alert_deliveries SET sent_at=? WHERE order_id=? AND kind=? AND attempts=? AND sent_at IS NULL`).bind(Date.now(),row.orderId,row.kind,claim.attempts).run();
            sent++;
        } catch { console.error('[Admin alerts] Delivery failed',row.orderId,row.kind); }
    }
    return sent;
}
export async function runAdminAlerts(env:{DB:D1Database;BOT_TOKEN:string;TEST_USER_ID:string}) {
    const chatId=Number(env.TEST_USER_ID?.trim());
    if (!Number.isSafeInteger(chatId)||chatId<=0||!/^\d+:[A-Za-z0-9_-]+$/.test(env.BOT_TOKEN??'')) { console.error('[Admin alerts] Configuration unavailable'); return; }
    try {
        const sent=await notifyAdmin(env.DB,async text=>{
            const response=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`,{
                method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({chat_id:chatId,text}), redirect:'manual', signal:AbortSignal.timeout(5000),
            });
            if(!response.ok) throw new Error('Telegram request failed');
            const result=await response.json<{ok?:boolean}>();
            if(result.ok!==true) throw new Error('Telegram rejected message');
        });
        if(sent) console.log('[Admin alerts] Sent:',sent);
    } catch { console.error('[Admin alerts] Scan failed'); }
}
