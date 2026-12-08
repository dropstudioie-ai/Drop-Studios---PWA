import { useMemo, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { unwrap } from '../../api';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../auth/AuthProvider';
import { formatPrice, parseEurosToCents } from '../../domain/money';
import { ErrorNotice, Field, Notice, PageSpinner, useToast } from '../../components/ui';
import { Section, Table, Td } from './shared';
import { WellhubFinance } from './Wellhub';

export interface HistoryRow {
  id: number;
  source: string;
  period_kind: 'year' | 'month';
  period_start: string; // YYYY-MM-DD
  gross_cents: number | null;
  net_cents: number | null;
  failed_cents: number | null;
  refunded_cents: number | null;
  pending_cents: number | null;
  forgiven_cents: number | null;
  is_estimate: boolean;
  note: string | null;
}

export interface AppMonth { month: string; kind: string; sales: number; gross_cents: number; refunded_cents: number; fee_cents: number }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Each year keeps its own colour (fixed by year, never by rank). Validated for colour-blind separation.
const YEAR_COLOURS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const yearColour = (y: number) => YEAR_COLOURS[(((y - 2022) % 8) + 8) % 8];

const eur = (c: number | null | undefined) => (c == null ? '—' : formatPrice(Math.round(c / 100) * 100));
const compact = (c: number) => (c >= 100000 ? `€${(c / 100000).toFixed(1)}k` : formatPrice(Math.round(c / 100) * 100));

/** Net sales per year and month: Glofox history plus the Drop app's own sales (net of refunds). */
export function buildSeries(history: HistoryRow[], app: AppMonth[], thisYear = new Date().getFullYear()) {
  const monthly = new Map<string, number>(); // 'YYYY-MM' -> cents
  const add = (k: string, c: number) => monthly.set(k, (monthly.get(k) ?? 0) + c);
  for (const r of history) if (r.period_kind === 'month' && r.net_cents != null) add(r.period_start.slice(0, 7), r.net_cents);
  const appByMonth = new Map<string, { gross: number; refunded: number; fees: number; byKind: Record<string, number>; sales: number }>();
  for (const a of app) {
    const k = a.month.slice(0, 7);
    const m = appByMonth.get(k) ?? { gross: 0, refunded: 0, fees: 0, byKind: {}, sales: 0 };
    m.gross += a.gross_cents; m.refunded += a.refunded_cents; m.fees += a.fee_cents; m.sales += a.sales;
    m.byKind[a.kind] = (m.byKind[a.kind] ?? 0) + a.gross_cents - a.refunded_cents;
    appByMonth.set(k, m);
    add(k, a.gross_cents - a.refunded_cents);
  }
  const yearRows = new Map<number, HistoryRow>();
  for (const r of history) if (r.period_kind === 'year') yearRows.set(Number(r.period_start.slice(0, 4)), r);
  const years = [...new Set([...yearRows.keys(), ...[...monthly.keys()].map((k) => Number(k.slice(0, 4)))])].sort();
  const appYear = (y: number) => [...appByMonth].filter(([k]) => k.startsWith(`${y}-`)).reduce((s, [, m]) => s + m.gross - m.refunded, 0);
  const yearly = years.map((y) => {
    const row = yearRows.get(y);
    const monthsSum = [...monthly].filter(([k]) => k.startsWith(`${y}-`)).reduce((s, [, c]) => s + c, 0);
    const app = appYear(y);
    // The yearly Glofox figure is exact; when it's missing, fall back to the months we have.
    const glofox = row?.net_cents ?? (monthsSum - app || null);
    const net = glofox == null && !app ? null : (glofox ?? 0) + app;
    // The current year is never complete, even with a Glofox total.
    return { year: y, row, glofox, app, net, partial: row?.net_cents == null || y >= thisYear };
  });
  return { monthly, appByMonth, years, yearly };
}

function NetChart({ years, monthly, appOnly }: { years: number[]; monthly: Map<string, number>; appOnly: Set<number> }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = 300, L = 56, R = 12, T = 12, B = 28;
  const max = Math.max(1, ...monthly.values());
  const top = Math.ceil(max / 250000) * 250000; // round up to €2,500 steps
  const x = (m: number) => L + (m * (W - L - R)) / 11;
  const y = (c: number) => T + (H - T - B) * (1 - c / top);
  const ticks = Array.from({ length: top / 250000 + 1 }, (_, i) => i * 250000);
  const series = years.map((yr) => ({ yr, pts: MONTHS.map((_, m) => monthly.get(`${yr}-${String(m + 1).padStart(2, '0')}`)) }));
  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-hidden>
        {years.map((yr) => <span key={yr} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: yearColour(yr) }} />{yr}{appOnly.has(yr) && <span className="text-muted">(Drop app only)</span>}</span>)}
      </div>
      <div className="-mx-4 overflow-x-auto px-4"><div className="relative min-w-[600px]">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Net sales per month, one line per year. The same figures are in the table below.">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--color-line)" />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-muted)">{t ? `€${t / 100000}k` : '€0'}</text>
            </g>
          ))}
          {MONTHS.map((m, i) => <text key={m} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--color-muted)">{m}</text>)}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--color-muted)" strokeDasharray="3 3" />}
          {series.map(({ yr, pts }) => {
            const segs: string[] = [];
            let d = '';
            pts.forEach((c, i) => { if (c == null) { if (d) segs.push(d); d = ''; } else d += `${d ? 'L' : 'M'}${x(i)},${y(c)}`; });
            if (d) segs.push(d);
            return (
              <g key={yr}>
                {segs.map((s, i) => <path key={i} d={s} fill="none" stroke={yearColour(yr)} strokeWidth={2} strokeLinejoin="round" />)}
                {pts.map((c, i) => c != null && (segs.length > 1 || pts.filter((p) => p != null).length === 1 || hover === i)
                  ? <circle key={i} cx={x(i)} cy={y(c)} r={4} fill={yearColour(yr)} stroke="#fff" strokeWidth={2} /> : null)}
              </g>
            );
          })}
          {MONTHS.map((m, i) => (
            <rect key={m} x={x(i) - (W - L - R) / 22} y={T} width={(W - L - R) / 11} height={H - T - B} fill="transparent"
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)} />
          ))}
        </svg>
        {hover != null && (
          <div className="pointer-events-none absolute top-2 rounded-lg border border-line bg-white p-2.5 text-xs shadow-lg"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: hover > 6 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)' }}>
            <p className="mb-1 font-bold">{MONTHS[hover]}</p>
            {[...series].reverse().map(({ yr, pts }) => (
              <p key={yr} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2 w-2 rounded-full" style={{ background: yearColour(yr) }} />{yr}
                <span className="ml-auto pl-3 font-semibold tabular-nums">{pts[hover] == null ? '—' : eur(pts[hover]!)}</span>
              </p>
            ))}
          </div>
        )}
      </div></div>
    </div>
  );
}

function HistoryForm({ editing, onSaved, onCancel }: { editing: HistoryRow | null; onSaved: () => void; onCancel: () => void }) {
  const toast = useToast();
  const init = (c: number | null | undefined) => (c == null ? '' : String(c / 100));
  const [kind, setKind] = useState<'year' | 'month'>(editing?.period_kind ?? 'year');
  const [period, setPeriod] = useState(editing ? (editing.period_kind === 'year' ? editing.period_start.slice(0, 4) : editing.period_start.slice(0, 7)) : '');
  const [vals, setVals] = useState({
    gross: init(editing?.gross_cents), net: init(editing?.net_cents), failed: init(editing?.failed_cents),
    refunded: init(editing?.refunded_cents), pending: init(editing?.pending_cents), forgiven: init(editing?.forgiven_cents),
  });
  const [estimate, setEstimate] = useState(editing?.is_estimate ?? false);
  const [note, setNote] = useState(editing?.note ?? '');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof vals) => (e: { target: { value: string } }) => setVals((v) => ({ ...v, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const okPeriod = kind === 'year' ? /^\d{4}$/.test(period) : /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
    if (!okPeriod) { toast(kind === 'year' ? 'Type the year, like 2026' : 'Pick the month', 'error'); return; }
    const cents: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(vals)) {
      if (!v.trim()) { cents[k] = null; continue; }
      const c = parseEurosToCents(v);
      if (c == null) { toast(`Check the ${k} amount`, 'error'); return; }
      cents[k] = c;
    }
    if (Object.values(cents).every((c) => c == null)) { toast('Add at least one amount', 'error'); return; }
    setBusy(true);
    try {
      unwrap(await supabase.from('finance_history').upsert({
        source: editing?.source ?? 'glofox', period_kind: kind, period_start: kind === 'year' ? `${period}-01-01` : `${period}-01`,
        gross_cents: cents.gross, net_cents: cents.net, failed_cents: cents.failed, refunded_cents: cents.refunded,
        pending_cents: cents.pending, forgiven_cents: cents.forgiven, is_estimate: estimate, note: note.trim() || null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'source,period_kind,period_start' }));
      toast('Saved');
      onSaved();
    } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card grid gap-3 p-4 sm:grid-cols-3">
      <Field label="Period">
        <select className="input" value={kind} onChange={(e) => { setKind(e.target.value as 'year' | 'month'); setPeriod(''); }} disabled={!!editing}>
          <option value="year">Whole year</option>
          <option value="month">One month</option>
        </select>
      </Field>
      <Field label={kind === 'year' ? 'Year' : 'Month'}>
        {kind === 'year'
          ? <input className="input" inputMode="numeric" placeholder="2026" value={period} onChange={(e) => setPeriod(e.target.value.trim())} disabled={!!editing} />
          : <input className="input" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} disabled={!!editing} />}
      </Field>
      <Field label="Net sales (€)"><input className="input" inputMode="decimal" value={vals.net} onChange={set('net')} /></Field>
      <Field label="Gross sales (€)"><input className="input" inputMode="decimal" value={vals.gross} onChange={set('gross')} /></Field>
      <Field label="Failed payments (€)"><input className="input" inputMode="decimal" value={vals.failed} onChange={set('failed')} /></Field>
      <Field label="Refunded (€)"><input className="input" inputMode="decimal" value={vals.refunded} onChange={set('refunded')} /></Field>
      <Field label="Pending (€)"><input className="input" inputMode="decimal" value={vals.pending} onChange={set('pending')} /></Field>
      <Field label="Forgiven (€)"><input className="input" inputMode="decimal" value={vals.forgiven} onChange={set('forgiven')} /></Field>
      <Field label="Note" hint="Where the figure came from"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Glofox › Reports › Sales" /></Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-3">
        <input type="checkbox" checked={estimate} onChange={(e) => setEstimate(e.target.checked)} /> Estimate (e.g. read off a chart)
      </label>
      <div className="flex gap-2 sm:col-span-3">
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add figures'}</button>
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default function AdminFinance() {
  const { canViewFinance } = useAuth();
  const history = useAsync(async () => unwrap(await supabase.from('finance_history').select('*').order('period_start')) as HistoryRow[], []);
  const app = useAsync(async () => unwrap(await supabase.rpc('admin_finance_app_monthly')) as AppMonth[], []);
  const [form, setForm] = useState<{ editing: HistoryRow | null } | null>(null);
  const data = useMemo(() => (history.data && app.data ? buildSeries(history.data, app.data) : null), [history.data, app.data]);

  if (!canViewFinance) return <Notice>Finance is only visible to admins with finance access.</Notice>;
  if (history.error || app.error) return <ErrorNotice error={(history.error ?? app.error)!} onRetry={() => { void history.reload(); void app.reload(); }} />;
  if (!data || !history.data || !app.data) return <PageSpinner />;

  const { yearly, years, monthly, appByMonth } = data;
  const complete = yearly.filter((y) => !y.partial && y.net != null);
  const best = complete.reduce<(typeof yearly)[number] | null>((b, y) => (!b || (y.net ?? 0) > (b.net ?? 0) ? y : b), null);
  const last = complete[complete.length - 1];
  const appMonths = [...appByMonth].sort(([a], [b]) => b.localeCompare(a));
  const appTotal = appMonths.reduce((s, [, m]) => s + m.gross - m.refunded, 0);
  const reload = () => { setForm(null); void history.reload(); };

  return (
    <div>
      <div className="mb-8 grid gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Best year</p>
          <p className="mt-1 font-display text-2xl font-black">{best ? eur(best.net) : '—'}</p>
          <p className="mt-1 text-xs text-muted">{best ? `Net sales in ${best.year}` : 'No yearly figures yet'}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Last full year</p>
          <p className="mt-1 font-display text-2xl font-black">{last ? eur(last.net) : '—'}</p>
          <p className="mt-1 text-xs text-muted">{last ? `${last.year}${(() => { const p = yearly.find((y) => y.year === last.year - 1); return p?.net ? `, ${change(last.net!, p.net)} on ${p.year}` : ''; })()}` : ''}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Drop app so far</p>
          <p className="mt-1 font-display text-2xl font-black">{eur(appTotal)}</p>
          <p className="mt-1 text-xs text-muted">Card sales after refunds, since the app opened</p>
        </div>
      </div>

      <Section title="Net sales by year" actions={<button className="btn-outline btn-sm" onClick={() => setForm({ editing: null })}>+ Add figures</button>}>
        {form && <div className="mb-4"><HistoryForm key={form.editing?.id ?? 'new'} editing={form.editing} onSaved={reload} onCancel={() => setForm(null)} /></div>}
        <Table head={['Year', 'Net sales', 'Change', 'Gross sales', 'Failed', 'Refunded', 'Where from', '']}>
          {[...yearly].reverse().map((y) => {
            const prev = yearly.find((p) => p.year === y.year - 1);
            return (
              <tr key={y.year}>
                <Td className="font-bold">{y.year}</Td>
                <Td className="font-semibold tabular-nums">{eur(y.net)}{y.partial && y.net != null && <span className="ml-1 text-xs font-normal text-muted">(so far)</span>}</Td>
                <Td className="tabular-nums">{y.net != null && prev?.net && !y.partial ? change(y.net, prev.net) : '—'}</Td>
                <Td className="tabular-nums">{eur(y.row?.gross_cents)}</Td>
                <Td className="tabular-nums">{eur(y.row?.failed_cents)}</Td>
                <Td className="tabular-nums">{eur(y.row?.refunded_cents)}</Td>
                <Td className="text-xs text-muted">{[y.glofox != null || y.row ? 'Glofox' : '', y.app ? `Drop app ${eur(y.app)}` : ''].filter(Boolean).join(' + ')}</Td>
                <Td>{y.row && <button className="text-sm font-semibold text-brand-700 underline" onClick={() => setForm({ editing: y.row! })}>Edit</button>}</Td>
              </tr>
            );
          })}
        </Table>
        <p className="mt-2 text-xs text-muted">Net sales = what was paid in, after refunds and failed payments. A year marked “so far” is still running or has no Glofox total yet. From November, sales are Glofox plus the Drop app.</p>
      </Section>

      <Section title="Month by month">
        <NetChart years={years} monthly={monthly} appOnly={new Set(yearly.filter((y) => y.app && y.glofox == null).map((y) => y.year))} />
        <div className="mt-4">
          <Table head={['Month', ...years.map(String)]}>
            {MONTHS.map((m, i) => (
              <tr key={m}>
                <Td className="font-semibold">{m}</Td>
                {years.map((yr) => { const c = monthly.get(`${yr}-${String(i + 1).padStart(2, '0')}`); return <Td key={yr} className="tabular-nums">{c == null ? '—' : compact(c)}</Td>; })}
              </tr>
            ))}
          </Table>
        </div>
        <p className="mt-2 text-xs text-muted">Glofox months were read off its charts, so each is accurate to about ±€150. Drop app months are exact.</p>
      </Section>

      <Section title="Drop app sales">
        <Table head={['Month', 'Memberships', 'Drop-ins', 'Studio rental', 'Refunded', 'Card fees', 'Net after fees']} empty={!appMonths.length}>
          {appMonths.map(([k, m]) => (
            <tr key={k}>
              <Td className="font-semibold">{MONTHS[Number(k.slice(5, 7)) - 1]} {k.slice(0, 4)}</Td>
              {['membership', 'drop_in', 'rental'].map((kind) => <Td key={kind} className="tabular-nums">{eur(m.byKind[kind] ?? 0)}</Td>)}
              <Td className="tabular-nums">{m.refunded ? `–${eur(m.refunded)}` : '—'}</Td>
              <Td className="tabular-nums">{m.fees ? `–${formatPrice(m.fees, 'EUR', { forceDecimals: true })}` : '—'}</Td>
              <Td className="font-semibold tabular-nums">{eur(m.gross - m.refunded - m.fees)}</Td>
            </tr>
          ))}
        </Table>
        <p className="mt-2 text-xs text-muted">Payments taken in the app (card and manual), without test payments. Sales taken on the Square reader in the studio aren’t included.</p>
      </Section>

      <WellhubFinance />
    </div>
  );
}

function change(now: number, before: number) {
  const p = Math.round(((now - before) / before) * 100);
  return `${p > 0 ? '+' : ''}${p}%`;
}
