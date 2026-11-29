import { useState } from 'react';
import { previewPrice } from '../pricing-preview';

type Pricing = { minUsdtRate: number; markupPercent: number; paymentFeePercent: number };
export type PricingSnapshot = { version: number; updatedAt: number | null; pricing: Pricing };
export type EditableSettings = PricingSnapshot & { mode: 'test'; editable: boolean; history: PricingSnapshot[] };
const fields = [
    { key: 'minUsdtRate', label: 'Минимальный курс USDT, ₽', min: 1, max: 1000 },
    { key: 'markupPercent', label: 'Наценка, %', min: 0, max: 100 },
    { key: 'paymentFeePercent', label: 'Расчётная комиссия, %', min: 0, max: 30 },
] as const;
const fmt = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
export default function PricingEditor({ settings, onSaved }: { settings: EditableSettings; onSaved: (settings: EditableSettings) => void }) {
    const [values, setValues] = useState(() => ({ minUsdtRate: String(settings.pricing.minUsdtRate), markupPercent: String(settings.pricing.markupPercent), paymentFeePercent: String(settings.pricing.paymentFeePercent) }));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const p = { minUsdtRate: Number(values.minUsdtRate), markupPercent: Number(values.markupPercent), paymentFeePercent: Number(values.paymentFeePercent) };
    const valid = fields.every(f => values[f.key].trim() !== '' && Number.isFinite(p[f.key]) && p[f.key] >= f.min && p[f.key] <= f.max && Math.abs(p[f.key]*100-Math.round(p[f.key]*100)) < 1e-7);
    const changed = fields.some(f => p[f.key] !== settings.pricing[f.key]);
    async function save() {
        if (!valid || !changed || busy) return;
        if (!window.confirm('Сохранить настройки для новых тестовых заказов? Уже созданные заказы не изменятся.')) return;
        setBusy(true); setError('');
        try {
            const res = await fetch('/admin/api/v2/settings', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Albik-Action': 'save-test-pricing' }, body: JSON.stringify({ version: settings.version, pricing: p }) });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
            onSaved(body as EditableSettings);
        } catch(e) { setError(e instanceof Error ? e.message : 'Ошибка сохранения'); }
        finally { setBusy(false); }
    }
    const example = previewPrice(1.515, 88.28, p.minUsdtRate, p.markupPercent, p.paymentFeePercent);
    return <>
        <section className="panel"><h2>Ценообразование</h2><p className="muted">Действует только в тестовом магазине. Новые цены применяются при следующем расчёте заказа. Комиссия является расчётной, а не реальным тарифом.</p>
            <form onSubmit={e => { e.preventDefault(); void save(); }}><div className="form-grid">{fields.map(f => <label key={f.key}>{f.label}<input type="number" step="0.01" min={f.min} max={f.max} value={values[f.key]} disabled={busy} onChange={e => setValues(old => ({...old,[f.key]:e.target.value}))}/></label>)}</div>
            {valid && example && <p className="muted">Пример: 100 Stars за {fmt(example.price)} ₽ при закупке 1,515 USDT и фиксированном демо-курсе 88,28 ₽.</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <div className="pricing-actions"><button type="submit" disabled={!valid || !changed || busy}>{busy ? 'Сохранение…' : 'Сохранить настройки'}</button><button type="button" disabled={busy || !changed} onClick={() => {setValues({ minUsdtRate: String(settings.pricing.minUsdtRate), markupPercent: String(settings.pricing.markupPercent), paymentFeePercent: String(settings.pricing.paymentFeePercent) });setError('');}}>Отменить изменения</button><span className="muted">Версия {settings.version}</span></div></form>
        </section>
        <section className="panel"><h2>История изменения цен</h2>{settings.history.length ? <div className="table-wrap"><table><thead><tr><th>Версия</th><th>Курс, ₽</th><th>Наценка</th><th>Комиссия</th><th>Дата (UTC+5)</th></tr></thead><tbody>{settings.history.map(row => <tr key={row.version}><td>{row.version}</td><td>{fmt(row.pricing.minUsdtRate)}</td><td>{fmt(row.pricing.markupPercent)}%</td><td>{fmt(row.pricing.paymentFeePercent)}%</td><td>{row.updatedAt === null ? '—' : new Date(row.updatedAt).toLocaleString('ru-RU',{timeZone:'Asia/Yekaterinburg'})}</td></tr>)}</tbody></table></div> : <p className="muted">Пока используются исходные настройки. История появится после первого сохранения.</p>}</section>
    </>;
}
