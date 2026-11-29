import { previewPrice } from './pricing-preview';
import OperationsEditor from './components/OperationsEditor';
import PricingEditor from './components/PricingEditor';
import type { EditableSettings } from './components/PricingEditor';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import './App.css';
type Page = 'overview' | 'orders' | 'clients' | 'finance' | 'events' | 'provider' | 'settings';
type Order = {
    id: string;
    userId: number;
    username: string | null;
    recipient: string;
    quantity: number;
    status: string;
    priceKopecks: number;
    costKopecks: number;
    feeKopecks: number;
    profitKopecks: number;
    createdAt: number;
    updatedAt: number;
    expiresAt: number;
    dispatchCount: number;
    dispatchAt: number | null;
    lockUntil: number | null;
    costUsdtMicros: number;
    usdtRate: number;
    paidKopecks: number | null;
    paidAt: number | null;
    supplierCostMicros: number | null;
};
type Event = {
    id: number;
    orderId: string;
    event: string;
    oldStatus: string | null;
    newStatus: string | null;
    detail: string | null;
    createdAt: number;
};
type Client = {
    id: number;
    username: string | null;
    createdAt: number;
    paidOrders: number;
    revenueKopecks: number;
    totalStars: number;
};
type Stats = {
    revenueKopecks: number;
    paidOrders: number;
    completedOrders: number;
    pendingOrders: number;
    totalStars: number;
    costKopecks: number;
    feeKopecks: number;
    profitKopecks: number;
    completedRevenueKopecks: number;
    supplierCostMicros: number;
    totalUsers: number;
    totalOrders: number;
};
type Daily = {
    date: string;
    revenueKopecks: number;
    profitKopecks: number;
    orders: number;
};
type Overview = {
    stats: Stats;
    chart: Daily[];
    recentOrders: Order[];
};
type Listing<T> = {
    rows: T[];
    page: number;
    hasNext: boolean;
};
type Provider = {
    mockReady: boolean;
    rate: number;
    failures: number;
    last: {
        createdAt: number;
        costUsdtMicros: number;
    } | null;
};
type Settings = {
    pricing: {
        minUsdtRate: number;
        markupPercent: number;
        paymentFeePercent: number;
    };
    editable: boolean;
};
const pages: {
    key: Page;
    title: string;
    icon: string;
    desc: string;
}[] = [
    { key: 'overview', title: 'Обзор', icon: '⌘', desc: 'Ключевые показатели и динамика магазина' },
    { key: 'orders', title: 'Заказы', icon: '▤', desc: 'Поиск, статусы и история обработки' },
    { key: 'clients', title: 'Клиенты', icon: '◎', desc: 'Пользователи и их тестовые покупки' },
    { key: 'finance', title: 'Финансы', icon: '₽', desc: 'Оборот, затраты и расчётная маржа' },
    { key: 'events', title: 'Журнал', icon: '≡', desc: 'События заказов и ошибки обработки' },
    { key: 'provider', title: 'Поставщик', icon: '◈', desc: 'Локальная имитация поставщика без внешнего API' },
    { key: 'settings', title: 'Настройки', icon: '⚙', desc: 'Текущая конфигурация и калькулятор цены' },
];
const statuses: Record<string, string> = { draft: 'Черновик', awaiting_test_payment: 'Ожидает оплаты', test_paid: 'В обработке', test_completed: 'Выполнен', cancelled: 'Отменён', expired: 'Просрочен' };
const events: Record<string, string> = { order_created: 'Создание', status_changed: 'Смена статуса', dispatch_attempt: 'Постановка в очередь', dispatch_failed: 'Ошибка очереди', fulfillment_failed: 'Ошибка исполнения', notification_failed: 'Ошибка уведомления', admin_retry_requested: 'Ручное восстановление' };
const num = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const rub = (n: number) => num(n / 100) + ' ₽';
const date = (n: number | null) => n == null ? '—' : new Date(n).toLocaleString('ru-RU', { timeZone: 'Asia/Yekaterinburg', dateStyle: 'short', timeStyle: 'short' });
const usdt = (n: number | null) => n == null ? '—' : (n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 6 }) + ' USDT';
function status(o: Order) { return (o.status === 'awaiting_test_payment' || o.status === 'draft') && o.expiresAt <= Date.now() ? 'expired' : o.status; }
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch('/admin/api/v2' + path, { ...init, credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
            const json = await res.json();
            if (json.error)
                message = json.error;
        }
        catch { /* non-JSON response */ }
        throw new Error(message);
    }
    return res.json() as Promise<T>;
}
function useData<T>(path: string, refresh: number) {
    const [state, setState] = useState<{
        path: string;
        refresh: number;
        data: T | null;
        error: string;
    }>({ path: '', refresh: -1, data: null, error: '' });
    useEffect(() => { const ctrl = new AbortController(); api<T>(path, { signal: ctrl.signal }).then(data => { if (!ctrl.signal.aborted)
        setState({ path, refresh, data, error: '' }); }).catch(e => { if (!ctrl.signal.aborted)
        setState({ path, refresh, data: null, error: e instanceof Error ? e.message : 'Ошибка загрузки' }); }); return () => ctrl.abort(); }, [path, refresh]);
    return state.path === path && state.refresh === refresh ? { data: state.data, error: state.error, loading: false } : { data: null, error: '', loading: true };
}
function Load({ loading, error, children }: {
    loading: boolean;
    error: string;
    children: ReactNode;
}) { return loading ? <div className="panel empty" role="status">Загрузка данных…</div> : error ? <div className="panel error" role="alert">{error}</div> : <>{children}</>; }
function Card({ label, value, note }: {
    label: string;
    value: ReactNode;
    note?: string;
}) { return <article className="stat-card"><span className="muted">{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</article>; }
function Status({ value }: {
    value: string;
}) { return <span className={'status ' + value}>{statuses[value] ?? value}</span>; }
function Pager({ page, next, onChange }: {
    page: number;
    next: boolean;
    onChange: (n: number) => void;
}) { return <div className="pager"><button disabled={page === 1} onClick={() => onChange(page - 1)}>← Назад</button><span>Страница {page}</span><button disabled={!next} onClick={() => onChange(page + 1)}>Далее →</button></div>; }
function Period({ days, onChange }: {
    days: number;
    onChange: (n: number) => void;
}) { return <div className="switch">{[7, 30, 90].map(n => <button key={n} className={n === days ? 'active' : ''} onClick={() => onChange(n)}>{n} дней</button>)}</div>; }
function Graph({ rows }: {
    rows: Daily[];
}) {
    const [metric, setMetric] = useState<'revenueKopecks' | 'profitKopecks' | 'orders'>('revenueKopecks');
    const values = rows.map(d => metric === 'orders' ? d[metric] : d[metric] / 100);
    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    const range = max - min || 1;
    const y = (v: number) => 174 - (v - min) / range * 140;
    return <section className="panel graph"><div className="section-head"><div><h2>Динамика</h2><p className="muted">По дате тестового платежа · UTC+5</p></div><div className="switch">{(['revenueKopecks', 'profitKopecks', 'orders'] as const).map((m, i) => <button key={m} className={m === metric ? 'active' : ''} onClick={() => setMetric(m)}>{['Оборот', 'Маржа', 'Заказы'][i]}</button>)}</div></div><div className="chart-summary">{num(values.reduce((a, b) => a + b, 0))}{metric === 'orders' ? '' : ' ₽'}</div><svg className="chart" viewBox="0 0 760 215" role="img" aria-label="График выбранного показателя по дням">{[0, 1, 2, 3, 4].map(i => { const v = min + range * i / 4; return <g key={i}><line x1="72" x2="744" y1={y(v)} y2={y(v)} stroke="#303947" strokeDasharray="4 4"/><text x="64" y={y(v) + 4} textAnchor="end" fill="#92a0b5" fontSize="11">{num(v)}</text></g>; })}{values.map((v, i) => { const w = 672 / Math.max(1, values.length); return <rect key={rows[i].date} x={72 + i * w + w * .12} y={Math.min(y(0), y(v))} width={w * .76} height={Math.abs(y(0) - y(v))} rx="2" fill={v < 0 ? '#e58e93' : '#83aaf0'}><title>{rows[i].date}: {num(v)}{metric === 'orders' ? '' : ' ₽'}</title></rect>; })}{rows.map((d, i) => (i === 0 || i === rows.length - 1 || i % Math.ceil(rows.length / 6) === 0) && <text key={d.date} x={72 + (i + .5) * 672 / rows.length} y="198" textAnchor="middle" fill="#92a0b5" fontSize="11">{d.date.slice(5).split('-').reverse().join('.')}</text>)}</svg><details><summary>Данные по дням</summary><div className="table-wrap"><table><thead><tr><th>Дата</th><th>Оборот</th><th>Маржа</th><th>Платежи</th></tr></thead><tbody>{rows.map(r => <tr key={r.date}><td>{r.date}</td><td>{rub(r.revenueKopecks)}</td><td>{rub(r.profitKopecks)}</td><td>{r.orders}</td></tr>)}</tbody></table></div></details></section>;
}
function OrderTable({ rows, onOpen }: {
    rows: Order[];
    onOpen: (id: string) => void;
}) { return <div className="table-wrap"><table><thead><tr><th>Заказ</th><th>Получатель</th><th>Stars</th><th>Цена</th><th>Статус</th><th>Создан</th></tr></thead><tbody>{rows.map(o => <tr key={o.id}><td><button className="link" onClick={() => onOpen(o.id)}>#{o.id.slice(0, 8)}</button></td><td>@{o.recipient.replace(/^@/, '')}</td><td>{num(o.quantity)}</td><td>{rub(o.priceKopecks)}</td><td><Status value={status(o)}/></td><td>{date(o.createdAt)}</td></tr>)}{!rows.length && <tr><td colSpan={6} className="empty">Заказов нет</td></tr>}</tbody></table></div>; }
function OverviewPage({ refresh, finance, onOpen }: {
    refresh: number;
    finance: boolean;
    onOpen: (id: string) => void;
}) {
    const [days, setDays] = useState(30);
    const state = useData<Overview>(`/overview?days=${days}`, refresh);
    const s = state.data?.stats;
    return <><div className="toolbar"><span className="muted">Период · включая сегодня</span><Period days={days} onChange={setDays}/></div><Load {...state}>{s && state.data && <><div className="cards">{finance ? <><Card label="Тестовый оборот" value={rub(s.revenueKopecks)}/><Card label="Оборот завершённых" value={rub(s.completedRevenueKopecks)}/><Card label="Расчётная себестоимость" value={rub(s.costKopecks)}/><Card label="Расчётная комиссия" value={rub(s.feeKopecks)}/><Card label="Расчётная маржа" value={rub(s.profitKopecks)}/><Card label="Цена dry-run" value={usdt(s.supplierCostMicros)} note="Условная стоимость исполнения, не списание"/></> : <><Card label="Тестовый оборот" value={rub(s.revenueKopecks)}/><Card label="Расчётная маржа" value={rub(s.profitKopecks)}/><Card label="Пользователи" value={num(s.totalUsers)} note="За всё время"/><Card label="Создано заказов" value={num(s.totalOrders)}/><Card label="Оплачено / выполнено" value={`${s.paidOrders} / ${s.completedOrders}`}/><Card label="Stars (тест)" value={num(s.totalStars)} note={`Ожидают обработки: ${s.pendingOrders}`}/></>}</div><Graph rows={state.data.chart}/>{finance ? <div className="panel note">Маржа и затраты относятся к завершённым тестовым заказам по дате оплаты. Это оценка из сохранённой цены заказа, без налогов и иных фактических расходов. Реальных денежных операций нет.</div> : <section className="panel"><div className="section-head"><h2>Последние заказы</h2><span className="muted">За всё время</span></div><OrderTable rows={state.data.recentOrders} onOpen={onOpen}/></section>}</>}</Load></>;
}
function OrdersPage({ refresh, onOpen, user, clearUser }: {
    refresh: number;
    onOpen: (id: string) => void;
    user: number | null;
    clearUser: () => void;
}) {
    const [q, setQ] = useState('');
    const [filter, setFilter] = useState('');
    const [page, setPage] = useState(1);
    const params = new URLSearchParams({ q, status: filter, page: String(page) });
    if (user !== null)
        params.set('user', String(user));
    const state = useData<Listing<Order>>('/orders?' + params, refresh);
    return <><div className="toolbar filters"><input aria-label="Поиск заказов" placeholder="Номер, username или ID" value={q} onChange={e => { setQ(e.target.value); setPage(1); }}/><select aria-label="Статус заказа" value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}><option value="">Все статусы</option>{Object.entries(statuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>{user !== null && <button onClick={() => { clearUser(); setPage(1); }}>Клиент {user} ×</button>}</div><Load {...state}>{state.data && <section className="panel"><OrderTable rows={state.data.rows} onOpen={onOpen}/><Pager page={page} next={state.data.hasNext} onChange={setPage}/><p className="muted tiny">Просроченные неоплаченные заказы определяются по сроку оплаты.</p></section>}</Load></>;
}
function ClientsPage({ refresh, onClient }: {
    refresh: number;
    onClient: (id: number) => void;
}) { const [q, setQ] = useState(''); const [page, setPage] = useState(1); const state = useData<Listing<Client>>('/clients?' + new URLSearchParams({ q, page: String(page) }), refresh); return <><div className="toolbar"><input aria-label="Поиск клиента" placeholder="Username или Telegram ID" value={q} onChange={e => { setQ(e.target.value); setPage(1); }}/></div><Load {...state}>{state.data && <section className="panel"><div className="table-wrap"><table><thead><tr><th>Клиент</th><th>ID</th><th>Платежи</th><th>Тестовый оборот</th><th>Stars</th><th>Регистрация</th></tr></thead><tbody>{state.data.rows.map(r => <tr key={r.id}><td><button className="link" onClick={() => onClient(r.id)}>{r.username ? '@' + r.username : 'Без username'}</button></td><td>{r.id}</td><td>{r.paidOrders}</td><td>{rub(r.revenueKopecks)}</td><td>{num(r.totalStars)}</td><td>{date(r.createdAt)}</td></tr>)}{!state.data.rows.length && <tr><td colSpan={6} className="empty">Клиентов нет</td></tr>}</tbody></table></div><Pager page={page} next={state.data.hasNext} onChange={setPage}/></section>}</Load></>; }
function EventTable({ rows, onOpen }: {
    rows: Event[];
    onOpen?: (id: string) => void;
}) { return <div className="table-wrap"><table><thead><tr><th>Дата</th>{onOpen && <th>Заказ</th>}<th>Событие</th><th>Изменение</th><th>Детали</th></tr></thead><tbody>{rows.map(e => <tr key={e.id}><td>{date(e.createdAt)}</td>{onOpen && <td><button className="link" onClick={() => onOpen(e.orderId)}>#{e.orderId.slice(0, 8)}</button></td>}<td className={e.event.endsWith('failed') ? 'failure' : ''}>{events[e.event] ?? e.event}</td><td>{e.oldStatus || e.newStatus ? `${e.oldStatus ? statuses[e.oldStatus] ?? e.oldStatus : '—'} → ${e.newStatus ? statuses[e.newStatus] ?? e.newStatus : '—'}` : '—'}</td><td className="wrap-cell">{e.detail ?? '—'}</td></tr>)}{!rows.length && <tr><td colSpan={onOpen ? 5 : 4} className="empty">Событий нет</td></tr>}</tbody></table></div>; }
function EventsPage({ refresh, onOpen }: {
    refresh: number;
    onOpen: (id: string) => void;
}) { const [q, setQ] = useState(''); const [event, setEvent] = useState(''); const [page, setPage] = useState(1); const state = useData<Listing<Event>>('/events?' + new URLSearchParams({ q, event, page: String(page) }), refresh); return <><div className="toolbar filters"><input aria-label="Поиск события" placeholder="Номер заказа" value={q} onChange={e => { setQ(e.target.value); setPage(1); }}/><select aria-label="Тип события" value={event} onChange={e => { setEvent(e.target.value); setPage(1); }}><option value="">Все события</option>{Object.entries(events).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div><Load {...state}>{state.data && <section className="panel"><EventTable rows={state.data.rows} onOpen={onOpen}/><Pager page={page} next={state.data.hasNext} onChange={setPage}/></section>}</Load></>; }
function ProviderPage({ refresh }: {
    refresh: number;
}) { const state = useData<Provider>('/provider', refresh); const [probe, setProbe] = useState<{
    price: number;
    latencyMs: number;
    checkedAt: number;
} | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); async function check() { setBusy(true); setError(''); setProbe(null); try {
    setProbe(await api('/provider/check', { method: 'POST', headers: { 'X-Albik-Action': 'check-provider' } }));
}
catch (e) {
    setError(e instanceof Error ? e.message : 'Ошибка');
}
finally {
    setBusy(false);
} } return <Load {...state}>{state.data && <><div className="cards"><Card label="Mock Provider" value={state.data.mockReady ? 'Активен' : 'Недоступен'}/><Card label="Последний dry-run" value={date(state.data.last?.createdAt ?? null)}/><Card label="Ошибки за 24 часа" value={state.data.failures}/><Card label="Фиксированный демо-курс" value={num(state.data.rate) + ' ₽'} note="Не рыночный курс"/></div><section className="panel"><div className="section-head"><div><h2>Проверка симулятора</h2><p className="muted">Локальный расчёт цены 100 Stars; сетевых запросов к поставщику нет.</p></div><button disabled={busy || !state.data.mockReady} onClick={() => void check()}>{busy ? 'Проверяем…' : 'Проверить симулятор'}</button></div>{probe && <p role="status">Ответ получен: {probe.price.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} USDT · {probe.latencyMs} мс · {date(probe.checkedAt)}</p>}{error && <p className="error" role="alert">{error}</p>}<p className="muted tiny">Симулятор проверяет только формат username и расчёт цены. Реальная выдача отсутствует.</p></section></>}</Load>; }
function Calculator({ pricing }: {
    pricing: Settings['pricing'];
}) { const [cost, setCost] = useState('1.515'); const [rate, setRate] = useState(String(pricing.minUsdtRate)); const [markup, setMarkup] = useState(String(pricing.markupPercent)); const [fee, setFee] = useState(String(pricing.paymentFeePercent)); const valid = [cost, rate, markup, fee].every(x => x.trim() !== '' && Number.isFinite(Number(x))) && Number(cost) > 0 && Number(rate) > 0 && Number(markup) >= 0 && Number(fee) >= 0 && Number(fee) < 100; const preview = previewPrice(Number(cost), Number(rate), pricing.minUsdtRate, Number(markup), Number(fee)); return <section className="panel"><h2>Калькулятор сценария</h2><p className="muted">Изменения действуют только здесь, не меняют цены в Telegram.</p><div className="form-grid">{[{ label: 'Себестоимость, USDT', value: cost, set: setCost }, { label: 'Курс, ₽', value: rate, set: setRate }, { label: 'Наценка, %', value: markup, set: setMarkup }, { label: 'Комиссия, %', value: fee, set: setFee }].map(f => <label key={f.label}>{f.label}<input type="number" step="any" min="0" value={f.value} onChange={e => f.set(e.target.value)}/></label>)}</div>{valid && preview ? <div className="cards"><Card label="Цена" value={num(preview.price) + ' ₽'}/><Card label="Расчётная маржа" value={num(preview.margin) + ' ₽'}/></div> : <p className="error">Проверь введённые значения.</p>}</section>; }
function SettingsPage({ refresh }: { refresh: number }) {
    const state = useData<EditableSettings>('/settings', refresh);
    const [saved, setSaved] = useState<EditableSettings | null>(null);
    const current = state.data && (!saved || state.data.version >= saved.version ? state.data : saved);
    return <Load {...state}>{current && <>
        <div className="cards"><Card label="Минимальный курс" value={num(current.pricing.minUsdtRate) + ' ₽'}/><Card label="Наценка" value={num(current.pricing.markupPercent) + '%'}/><Card label="Расчётная комиссия" value={num(current.pricing.paymentFeePercent) + '%'}/></div>
        <OperationsEditor refresh={refresh}/>
        <PricingEditor key={current.version} settings={current} onSaved={setSaved}/>
        <Calculator key={current.version} pricing={current.pricing}/>
    </>}</Load>;
}
function OrderDetail({ id, onClose, refresh, onRefresh }: {
    id: string;
    onClose: () => void;
    refresh: number;
    onRefresh: () => void;
}) { const state = useData<{
    order: Order;
    events: Event[];
}>('/orders/' + encodeURIComponent(id), refresh); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); async function retry() { if (!window.confirm('Повторно отправить оплаченный тестовый заказ в очередь? Реальной закупки не будет.'))
    return; setBusy(true); setMessage(''); try {
    await api('/orders/' + encodeURIComponent(id) + '/retry', { method: 'POST', headers: { 'X-Albik-Action': 'retry-test' } });
    setMessage('Задание отправлено. Обнови данные после обработки.');
    onRefresh();
}
catch (e) {
    setMessage(e instanceof Error ? e.message : 'Ошибка');
}
finally {
    setBusy(false);
} } const o = state.data?.order; return <section className="panel detail"><div className="section-head"><div><h2>Заказ #{id.slice(0, 8)}</h2><p className="muted break">{id}</p></div><button onClick={onClose}>Закрыть</button></div><Load {...state}>{o && state.data && <><div className="detail-grid">{[['Статус', <Status value={status(o)}/>], ['Покупатель', `${o.username ? '@' + o.username : '—'} · ${o.userId}`], ['Получатель', '@' + o.recipient.replace(/^@/, '')], ['Количество', num(o.quantity) + ' Stars'], ['Цена', rub(o.priceKopecks)], ['Тестовый платёж', o.paidKopecks === null ? '—' : rub(o.paidKopecks)], ['Себестоимость (оценка)', rub(o.costKopecks)], ['Комиссия (оценка)', rub(o.feeKopecks)], ['Маржа (оценка)', rub(o.profitKopecks)], ['Цена поставщика dry-run', usdt(o.supplierCostMicros)], ['Создан', date(o.createdAt)], ['Оплачен', date(o.paidAt)], ['Попытки отправки', o.dispatchCount], ['Последняя отправка', date(o.dispatchAt)], ['Блокировка до', date(o.lockUntil)]].map(([label, value]) => <div key={String(label)}><span className="muted">{label}</span><strong>{value}</strong></div>)}</div>{o.status === 'test_paid' && <div className="toolbar"><button disabled={busy} onClick={() => void retry()}>{busy ? 'Отправляем…' : 'Повторить тестовую обработку'}</button><span className="muted">С учётом блокировки и интервала 5 минут.</span></div>}{message && <p role="status">{message}</p>}<h2 className="history-title">История событий (до 100)</h2><EventTable rows={state.data.events}/></>}</Load></section>; }
function App() { const [page, setPage] = useState<Page>('overview'); const [refresh, setRefresh] = useState(0); const [selected, setSelected] = useState<string | null>(null); const [user, setUser] = useState<number | null>(null); const current = pages.find(p => p.key === page)!; const reload = () => setRefresh(n => n + 1); function navigate(p: Page) { setPage(p); setSelected(null); setUser(null); } return <div className="shell"><aside className="sidebar"><div className="brand"><div className="logo">A</div><div><strong>ALBIK STORE</strong><small>ADMIN CONSOLE</small></div></div><nav aria-label="Разделы">{pages.map(p => <button key={p.key} className={page === p.key ? 'nav active' : 'nav'} aria-current={page === p.key ? 'page' : undefined} onClick={() => navigate(p.key)}><span aria-hidden="true">{p.icon}</span>{p.title}</button>)}</nav><div className="sidebar-footer"><span className="dot"/> DEMO ENVIRONMENT<br /><small>Без платежей и выдачи Stars</small></div></aside><main className="workspace"><header className="topbar"><span>Управление / {current.title}</span><span className="test-badge">DEMO MODE</span></header><div className="content"><div className="page-heading"><div><h1>{current.title}</h1><p className="muted">{current.desc}</p></div><button onClick={reload}>↻ Обновить</button></div>{selected && <OrderDetail key={selected} id={selected} onClose={() => setSelected(null)} refresh={refresh} onRefresh={reload}/>}<div hidden={!!selected}>{(page === 'overview' || page === 'finance') && <OverviewPage key={page} refresh={refresh} finance={page === 'finance'} onOpen={setSelected}/>}{page === 'orders' && <OrdersPage key={user ?? 'all'} refresh={refresh} onOpen={setSelected} user={user} clearUser={() => setUser(null)}/>}{page === 'clients' && <ClientsPage refresh={refresh} onClient={id => { setUser(id); setPage('orders'); }}/>}{page === 'events' && <EventsPage refresh={refresh} onOpen={setSelected}/>}{page === 'provider' && <ProviderPage refresh={refresh}/>}{page === 'settings' && <SettingsPage refresh={refresh}/>}</div><footer>Albik Store 2.0 · Тестовые данные · UTC+5</footer></div></main></div>; }
export default App;
