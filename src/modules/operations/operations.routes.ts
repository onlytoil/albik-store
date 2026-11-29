import { Hono } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import { HTTPException } from 'hono/http-exception';
import { getOperations, saveOperations, validateOperations } from './settings.service';
export function createOperationsApi() {
    const api=new Hono<{Bindings:{DB:D1Database;ADMIN_PASSWORD:string}}>();
    api.use('*',async(c,next)=>{
        c.header('Cache-Control','no-store');
        if(!c.env.ADMIN_PASSWORD||c.env.ADMIN_PASSWORD.length<32) return c.text('Admin unavailable',503);
        return basicAuth({username:'admin',password:c.env.ADMIN_PASSWORD,realm:'Albik Store Admin'})(c,next);
    });
    api.onError((err,c)=>{
        if(err instanceof HTTPException){const r=err.getResponse();const headers=new Headers(r.headers);headers.set('Cache-Control','no-store');return new Response(r.body,{status:r.status,statusText:r.statusText,headers});}
        console.error('[Operations API]',err.name);return c.json({error:'Ошибка сервера'},500);
    });
    api.get('/settings',async c=>{
        const [snapshot,stats]=await Promise.all([getOperations(c.env.DB),c.env.DB.prepare(`SELECT COUNT(CASE WHEN sent_at IS NOT NULL THEN 1 END) AS sent,COUNT(CASE WHEN sent_at IS NULL AND attempts>=3 THEN 1 END) AS failed,COUNT(CASE WHEN sent_at IS NULL AND attempts<3 THEN 1 END) AS pending,MAX(sent_at) AS lastSentAt FROM store_alert_deliveries`).first()]);
        return c.json({...snapshot,mode:'test',alerts:stats});
    });
    api.post('/settings',async c=>{
        if(c.req.header('Origin')!==new URL(c.req.url).origin||c.req.header('X-Albik-Action')!=='save-test-operations') return c.json({error:'Запрещённый источник запроса'},403);
        if(c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json') return c.json({error:'Ожидается JSON'},415);
        const raw=await c.req.text();if(raw.length>4096)return c.json({error:'Слишком большой запрос'},413);
        let body:{version?:unknown;settings?:unknown};
        try{const x=JSON.parse(raw);if(!x||typeof x!=='object'||Array.isArray(x))throw new Error();body=x;}catch{return c.json({error:'Некорректный JSON'},400);}
        const settings=validateOperations(body.settings);
        if(!settings||typeof body.version!=='number'||!Number.isSafeInteger(body.version)||body.version<0)return c.json({error:'Проверь настройки'},400);
        const saved=await saveOperations(c.env.DB,body.version,settings);
        if(!saved)return c.json({error:'Настройки изменились. Обнови страницу.'},409);
        return c.json({...saved,mode:'test'});
    });
    return api;
}
