import { useEffect, useState } from 'react';
type Settings={packages:number[];customEnabled:boolean;maintenance:boolean;alertsEnabled:boolean};
type Snapshot={version:number;updatedAt:number|null;settings:Settings;alerts?:{sent:number;failed:number;pending:number;lastSentAt:number|null}};
const endpoint='/admin/api/operations/settings';
async function request(init?:RequestInit):Promise<Snapshot>{
    const response=await fetch(endpoint,{cache:'no-store',credentials:'same-origin',...init});
    const data=await response.json().catch(()=>null);
    if(!response.ok)throw new Error(data?.error??`HTTP ${response.status}`);
    return data as Snapshot;
}
function Editor({snapshot,onSaved}:{snapshot:Snapshot;onSaved:(s:Snapshot)=>void}){
    const [packages,setPackages]=useState(snapshot.settings.packages.join(', '));
    const [customEnabled,setCustom]=useState(snapshot.settings.customEnabled);
    const [maintenance,setMaintenance]=useState(snapshot.settings.maintenance);
    const [alertsEnabled,setAlerts]=useState(snapshot.settings.alertsEnabled);
    const [busy,setBusy]=useState(false);const [error,setError]=useState('');
    const parts=packages.trim().split(/[\s,;]+/);const list=parts.map(Number).sort((a,b)=>a-b);
    const valid=parts.length>=1&&parts.length<=20&&parts.every(p=>/^\d+$/.test(p))&&list.every(n=>Number.isSafeInteger(n)&&n>=50&&n<=10000)&&new Set(list).size===list.length;
    const changed=JSON.stringify(list)!==JSON.stringify(snapshot.settings.packages)||customEnabled!==snapshot.settings.customEnabled||maintenance!==snapshot.settings.maintenance||alertsEnabled!==snapshot.settings.alertsEnabled;
    async function save(){if(!valid||!changed||busy)return;if(!window.confirm('Применить настройки тестового магазина? Уже оформленные заказы не изменятся.'))return;setBusy(true);setError('');try{const s=await request({method:'POST',headers:{'Content-Type':'application/json','X-Albik-Action':'save-test-operations'},body:JSON.stringify({version:snapshot.version,settings:{packages:list,customEnabled,maintenance,alertsEnabled}})});onSaved({...s,alerts:snapshot.alerts});}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить');}finally{setBusy(false);}}
    return <><section className="panel"><div className="section-head"><div><h2>Ассортимент и приём заказов</h2><p className="muted">Настройки применяются к новым тестовым заказам.</p></div><span className="test-badge">{snapshot.settings.maintenance?'ОБСЛУЖИВАНИЕ':'ПРИЁМ ОТКРЫТ'}</span></div>
        <form onSubmit={e=>{e.preventDefault();void save();}}><div className="form-grid"><label>Пакеты Stars (через запятую)<input value={packages} onChange={e=>setPackages(e.target.value)} disabled={busy}/><span className="muted">1–20 уникальных значений от 50 до 10 000.</span></label></div>
        {valid&&<div className="ops-packages">{list.map(n=><span key={n}>{n.toLocaleString('ru-RU')} ⭐</span>)}</div>}{!valid&&<p className="error">Проверь список пакетов: целые числа, без повторов.</p>}
        <div className="ops-switches"><label><input type="checkbox" checked={customEnabled} disabled={busy} onChange={e=>setCustom(e.target.checked)}/><div><strong>Произвольное количество</strong><span>Разрешить ввод 50–10 000 Stars вручную.</span></div></label><label><input type="checkbox" checked={maintenance} disabled={busy} onChange={e=>setMaintenance(e.target.checked)}/><div><strong>Техническое обслуживание</strong><span>Запретить создание новых заказов. Существующие заказы и профиль доступны.</span></div></label><label><input type="checkbox" checked={alertsEnabled} disabled={busy} onChange={e=>setAlerts(e.target.checked)}/><div><strong>Уведомления в Telegram</strong><span>Ошибки обработки и оплаченные тестовые заказы, зависшие более 10 минут. Получатель — разрешённый TEST_USER_ID.</span></div></label></div>
        {error&&<p className="error" role="alert">{error}</p>}<div className="pricing-actions"><button type="submit" disabled={!valid||!changed||busy}>{busy?'Сохраняем…':'Сохранить управление магазином'}</button><span className="muted">Версия {snapshot.version}</span></div></form></section>
        <section className="panel"><h2>Доставка уведомлений</h2><p className="muted">Проверка по существующему Cron каждые 5 минут. Не более 5 уведомлений за один запуск; до 3 попыток на событие.</p><div className="ops-packages"><span>Доставлено: {snapshot.alerts?.sent??0}</span><span>Не доставлено (до 3 попыток): {snapshot.alerts?.pending??0}</span><span>Исчерпали попытки: {snapshot.alerts?.failed??0}</span></div><p className="muted">Последняя доставка: {snapshot.alerts?.lastSentAt?new Date(snapshot.alerts.lastSentAt).toLocaleString('ru-RU',{timeZone:'Asia/Yekaterinburg'}):'—'}</p></section></>;
}
export default function OperationsEditor({refresh}:{refresh:number}){
    const [snapshot,setSnapshot]=useState<Snapshot|null>(null);const [error,setError]=useState('');
    useEffect(()=>{let active=true;void request().then(s=>{if(active){setSnapshot(old=>old&&old.version>s.version?old:s);setError('');}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Ошибка загрузки');});return()=>{active=false;};},[refresh]);
    return <>{error&&<p className="error" role="alert">Управление магазином: {error}</p>}{snapshot?<Editor key={snapshot.version} snapshot={snapshot} onSaved={setSnapshot}/>:!error&&<section className="panel">Загрузка управления магазином…</section>}</>;
}
