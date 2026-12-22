import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { addDaysToKey, fmt, formatKey, localDateKey } from '../../domain/time';
import { formatPrice, parseEurosToCents } from '../../domain/money';
import { messageFor } from '../../domain/messages';
import { ErrorNotice, Field, Notice, PageSpinner, useToast } from '../../components/ui';
import { Section, Table, Td, WEEKDAYS } from './shared';
import {
  setWellhubPayout, setWellhubRate, WELLHUB_REJECT, WELLHUB_STATUS, WELLHUB_UNMATCHED, wellhubReport, wellhubStaff,
  type WellhubEnv, type WellhubReport,
  wellhubErrorText,
} from '../../lib/wellhub';

const eur = (c: number | null | undefined) => (c == null ? '—' : formatPrice(c, 'EUR', { forceDecimals: true }));
const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : '—');
const accounts = (n: number) => `${n} ${n === 1 ? 'has' : 'have'} a Drop account`;
const monthLabel = (m: string) => formatKey(m, { month: 'long', year: 'numeric' });

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-black text-ink">{value}</p>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  );
}

/** Spreadsheet download of a table (opens in Excel / Numbers / Google Sheets). */
function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  a.download = `${name}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const CsvButton = ({ name, rows }: { name: string; rows: Record<string, unknown>[] }) =>
  rows.length ? <button className="btn-outline btn-sm" onClick={() => downloadCsv(name, rows)}>⬇ Spreadsheet</button> : null;

export default function AdminWellhub() {
  const today = localDateKey(new Date());
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [env, setEnv] = useState<WellhubEnv>('production');
  const report = useAsync(() => wellhubReport(from, to, env), [from, to, env]);
  const r = report.data;

  const ranges: [string, string, string][] = useMemo(() => {
    const firstThis = `${today.slice(0, 7)}-01`;
    const firstLast = `${addDaysToKey(firstThis, -1).slice(0, 7)}-01`;
    return [
      ['This month', firstThis, today],
      ['Last month', firstLast, addDaysToKey(firstThis, -1)],
      ['Last 30 days', addDaysToKey(today, -29), today],
      ['This year', `${today.slice(0, 4)}-01-01`, today],
      ['Next 3 weeks', today, addDaysToKey(today, 21)],
    ];
  }, [today]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm"><span className="label">From</span><input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm"><span className="label">To</span><input type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="text-sm"><span className="label">Wellhub system</span>
          <select className="input" value={env} onChange={(e) => setEnv(e.target.value as WellhubEnv)}>
            <option value="production">Live</option>
            <option value="sandbox">Test (sandbox)</option>
          </select>
        </label>
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        {ranges.map(([label, f, t]) => (
          <button key={label} className={`chip ${from === f && to === t ? 'bg-brand-600 text-white' : 'bg-canvas text-ink'}`} onClick={() => { setFrom(f); setTo(t); }}>{label}</button>
        ))}
      </div>
      {env === 'sandbox' && <div className="mb-4"><Notice tone="test">Test data from Wellhub’s sandbox: test users and bookings, never paid.</Notice></div>}
      {report.loading && !r ? <PageSpinner /> : report.error ? <ErrorNotice error={report.error} onRetry={report.reload} /> : r && (
        <ReportView r={r} reload={report.reload} />
      )}
    </div>
  );
}

export function ReportView({ r, reload }: { r: WellhubReport; reload: () => void }) {
  const s = r.summary;
  const money = r.can_see_money && r.finance;
  const everyone = s.member_attendance + s.attended;
  const nothing = s.requests + s.walk_ins + s.checkins_not_matched === 0;

  return (
    <>
      <Attention r={r} reload={reload} />

      {!r.environments.includes(r.environment) && (
        <div className="mb-6"><Notice>No Wellhub {r.environment === 'production' ? 'live' : 'test'} data yet. Once classes are on Wellhub and people book, everything appears here.</Notice></div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Wellhub visits" value={String(s.attended)}
          note={`${s.walk_ins} walk-in${s.walk_ins === 1 ? '' : 's'} · ${s.checked_in_by_staff} checked in by staff`} />
        <Stat label="Confirmed by Wellhub" value={String(s.visits_confirmed)}
          note={s.visits_unconfirmed ? `${s.visits_unconfirmed} not confirmed (not paid)` : 'What Wellhub pays for'} />
        {money ? (
          <Stat label="Estimated earnings" value={eur(r.finance!.estimated_cents ?? 0)}
            note={r.finance!.visits_without_rate ? `⚠️ ${r.finance!.visits_without_rate} visits have no rate: add one below` : r.finance!.payouts_cents != null ? `Paid by Wellhub: ${eur(r.finance!.payouts_cents)}` : 'Confirmed visits × your rate'} />
        ) : (
          <Stat label="Share of class attendance" value={pct(s.attended, everyone)} note={`${s.attended} Wellhub of ${everyone} people who came`} />
        )}
        <Stat label="Wellhub people" value={String(s.unique_users)} note={`${s.new_users} new · ${s.returning_users} came more than once`} />
        {money && <Stat label="Share of class attendance" value={pct(s.attended, everyone)} note={`${s.attended} Wellhub of ${everyone} people who came`} />}
        <Stat label="Bookings" value={String(s.accepted)}
          note={`${s.requests} requests · ${s.upcoming} still to come${s.avg_hours_booked_ahead != null ? ` · booked ${s.avg_hours_booked_ahead}h ahead on average` : ''}`} />
        <Stat label="No-shows" value={String(s.no_shows)} note={`${pct(s.no_shows, s.attended + s.no_shows)} of booked guests didn’t come`} />
        <Stat label="Cancellations" value={String(s.cancelled + s.late_cancelled)}
          note={`${s.late_cancelled} late · ${s.cancelled_by_studio} by the studio${s.expired ? ` · ${s.expired} expired` : ''}`} />
        <Stat label="Turned down" value={String(s.rejected)}
          note={Object.entries(s.rejected_reasons).map(([k, n]) => `${n} ${WELLHUB_REJECT[k]?.toLowerCase() ?? k}`).join(' · ') || 'None'} />
        <Stat label="Became Drop members" value={String(s.became_members)}
          note={money ? `${eur(r.finance!.converted_spend_cents)} spent since their first Wellhub class · ${accounts(s.already_members)}` : accounts(s.already_members)} />
        <Stat label="Classes with Wellhub guests" value={`${s.classes_with_wellhub}`} note={`of ${s.classes_listed} classes listed on Wellhub`} />
        <Stat label="Check-ins not counted" value={String(s.checkins_not_matched)}
          note={Object.entries(s.checkins_not_matched_reasons).map(([k, n]) => `${n} ${WELLHUB_UNMATCHED[k]?.toLowerCase() ?? k}`).join(' · ') || 'None'} />
      </div>

      {money && <MoneyPanel r={r} reload={reload} />}

      {!nothing && (
        <div className="mt-8">
          <Section title="Month by month" actions={<CsvButton name={`wellhub-months-${r.from}-${r.to}`} rows={r.by_month as unknown as Record<string, unknown>[]} />}>
            <Table head={['Month', 'Booked', 'Came', 'No-shows', 'Late cancels', 'Confirmed visits', 'People', ...(money ? ['Estimated', 'Paid by Wellhub', 'Difference'] : [])]}>
              {r.by_month.map((m) => (
                <tr key={m.month}>
                  <Td className="font-semibold">{monthLabel(m.month)}</Td>
                  <Td className="tabular-nums">{m.booked}</Td><Td className="tabular-nums">{m.attended}</Td>
                  <Td className="tabular-nums">{m.no_shows}</Td><Td className="tabular-nums">{m.late_cancelled}</Td>
                  <Td className="tabular-nums">{m.visits_confirmed}</Td><Td className="tabular-nums">{m.unique_users}</Td>
                  {money && <>
                    <Td className="tabular-nums">{eur(m.estimated_cents ?? 0)}{m.visits_without_rate ? <span className="block text-xs text-danger">{m.visits_without_rate} without a rate</span> : null}</Td>
                    <Td className="tabular-nums">{eur(m.payout_cents)}{m.payout_visits != null && <span className="block text-xs text-muted">{m.payout_visits} visits paid</span>}</Td>
                    <Td className="tabular-nums">{m.payout_cents == null ? '—' : eur(m.payout_cents - (m.estimated_cents ?? 0))}</Td>
                  </>}
                </tr>
              ))}
            </Table>
          </Section>

          <div>
            <Section title="By style">
              <Table head={['Style', 'Classes', 'Booked', 'Came', 'Walk-ins', 'No-shows', 'Late cancels', 'Turned down']} empty={!r.by_style.length}>
                {r.by_style.map((x) => (
                  <tr key={x.style}><Td className="font-semibold">{x.style}</Td><Td>{x.classes}</Td><Td>{x.booked}</Td><Td>{x.attended}</Td>
                    <Td>{x.walk_ins}</Td><Td>{x.no_shows}</Td><Td>{x.late_cancelled}</Td><Td>{x.rejected}</Td></tr>
                ))}
              </Table>
            </Section>
            <Section title="By teacher">
              <Table head={['Teacher', 'Classes', 'Booked', 'Came', 'Walk-ins', 'No-shows']} empty={!r.by_teacher.length}>
                {r.by_teacher.map((x) => (
                  <tr key={x.teacher}><Td className="font-semibold">{x.teacher}</Td><Td>{x.classes}</Td><Td>{x.booked}</Td><Td>{x.attended}</Td><Td>{x.walk_ins}</Td><Td>{x.no_shows}</Td></tr>
                ))}
              </Table>
            </Section>
          </div>

          <Section title="By day and time">
            <Table head={['Day', 'Time', 'Style', 'Classes', 'Booked', 'Came', 'No-shows', 'Came per class']} empty={!r.by_slot.length}>
              {r.by_slot.map((x) => (
                <tr key={`${x.weekday}-${x.time}-${x.style}`}><Td className="font-semibold">{WEEKDAYS[x.weekday]}</Td><Td>{x.time}</Td><Td>{x.style}</Td>
                  <Td>{x.classes}</Td><Td>{x.booked}</Td><Td>{x.attended}</Td><Td>{x.no_shows}</Td>
                  <Td className="tabular-nums">{x.classes ? (x.attended / x.classes).toFixed(1) : '—'}</Td></tr>
              ))}
            </Table>
          </Section>

          <Section title="Classes" actions={<CsvButton name={`wellhub-classes-${r.from}-${r.to}`} rows={r.classes as unknown as Record<string, unknown>[]} />}>
            <Table head={['Class', 'Teacher', 'Spots taken', 'Wellhub booked', 'Came', 'Walk-ins', 'No-shows', 'Cancelled', 'Turned down']} empty={!r.classes.length}>
              {r.classes.map((c) => (
                <tr key={c.session_id}>
                  <Td><span className="font-semibold">{c.title}</span><span className="block text-xs text-muted">{fmt.dateTime(c.starts_at)}</span></Td>
                  <Td>{c.teacher ?? '—'}</Td>
                  <Td className="tabular-nums">{c.booked_total} / {c.capacity}</Td>
                  <Td>{c.wellhub_booked}</Td><Td>{c.attended}</Td><Td>{c.walk_ins}</Td><Td>{c.no_shows}</Td><Td>{c.cancelled}</Td><Td>{c.rejected}</Td>
                </tr>
              ))}
            </Table>
          </Section>

          <Section title="Wellhub people" actions={<CsvButton name={`wellhub-people-${r.from}-${r.to}`} rows={r.users as unknown as Record<string, unknown>[]} />}>
            <Table head={['Name', 'Came', 'Booked', 'Walk-ins', 'No-shows', 'Late cancels', 'Favourite style', 'First seen', 'Last seen', 'Drop member']} empty={!r.users.length}>
              {r.users.map((u) => (
                <tr key={u.wellhub_user_id}>
                  <Td><span className="font-semibold">{u.full_name}</span>{u.is_new && <span className="chip ml-2 bg-brand-600 text-xs text-white">New</span>}
                    {u.email && <span className="block text-xs text-muted">{u.email}</span>}
                    <span className="block text-xs text-muted">Wellhub ID {u.wellhub_user_id}</span></Td>
                  <Td>{u.visits}</Td><Td>{u.bookings}</Td><Td>{u.walk_ins}</Td><Td>{u.no_shows}</Td><Td>{u.late_cancelled}</Td>
                  <Td>{u.favourite_style ?? '—'}</Td>
                  <Td className="whitespace-nowrap">{fmt.date(u.first_seen)}</Td><Td className="whitespace-nowrap">{fmt.date(u.last_seen)}</Td>
                  <Td>{u.became_member ? <span className="font-semibold text-success">Bought a membership{u.spent_after_cents ? ` · ${eur(u.spent_after_cents)}` : ''}</span>
                    : u.profile_id ? 'Has an account' : '—'}
                    {u.profile_id && <Link className="block text-xs font-semibold text-brand-700 underline" to={`/admin/customers?user=${u.profile_id}`}>Open member</Link>}</Td>
                </tr>
              ))}
            </Table>
            <p className="mt-2 text-xs text-muted">“Drop member” matches the email Wellhub shares with a Drop account. Names and emails are removed 12 months after the class.</p>
          </Section>

          <Section title="Every booking" actions={<CsvButton name={`wellhub-bookings-${r.from}-${r.to}`} rows={r.bookings as unknown as Record<string, unknown>[]} />}>
            <Table head={['Class', 'Person', 'What happened', 'Booked at', 'Answered', 'Checked in', 'Wellhub booking']} empty={!r.bookings.length}>
              {r.bookings.map((b) => (
                <tr key={b.id}>
                  <Td><span className="font-semibold">{b.title ?? '—'}</span><span className="block text-xs text-muted">{fmt.dateTime(b.class_at)}{b.teacher ? ` · ${b.teacher}` : ''}</span></Td>
                  <Td>{b.full_name}{b.email && <span className="block text-xs text-muted">{b.email}</span>}</Td>
                  <Td>{WELLHUB_STATUS[b.shown_status] ?? b.shown_status}{b.walk_in ? ' · walk-in' : ''}
                    {b.reject_reason && <span className="block text-xs text-muted">{WELLHUB_REJECT[b.reject_reason] ?? b.reject_reason}</span>}
                    {b.cancel_reason && <span className="block text-xs text-muted">“{b.cancel_reason}”</span>}
                    {b.cancelled_at && <span className="block text-xs text-muted">{fmt.dateTime(b.cancelled_at)}</span>}</Td>
                  <Td className="whitespace-nowrap">{b.walk_in ? '—' : fmt.dateTime(b.requested_at)}</Td>
                  <Td>{b.walk_in ? '—' : b.answered_at ? `${b.answer === 'RESERVED' ? 'Accepted' : 'Turned down'} ${fmt.time(b.answered_at)}`
                    : <span className="text-danger">Not delivered{b.answer_error ? ` (${wellhubErrorText(b.answer_error)})` : ''}</span>}</Td>
                  <Td className="whitespace-nowrap">{b.checked_in_at ? `${fmt.time(b.checked_in_at)}${b.checked_in_by_staff ? ' (staff)' : ''}` : '—'}</Td>
                  <Td className="text-xs text-muted">{b.walk_in ? '—' : b.booking_number}</Td>
                </tr>
              ))}
            </Table>
          </Section>

          <Section title="Every check-in" actions={<CsvButton name={`wellhub-checkins-${r.from}-${r.to}`} rows={r.checkins as unknown as Record<string, unknown>[]} />}>
            <Table head={['When', 'Person', 'Class', 'How', 'Wellhub', ...(money ? ['Rate'] : [])]} empty={!r.checkins.length}>
              {r.checkins.map((c) => (
                <tr key={c.id}>
                  <Td className="whitespace-nowrap">{fmt.dateTime(c.checked_in_at)}</Td>
                  <Td>{c.full_name}</Td>
                  <Td>{c.title ?? <span className="text-muted">{WELLHUB_UNMATCHED[c.unmatched_reason ?? 'unknown']}</span>}</Td>
                  <Td>{c.manual ? 'By staff' : 'Wellhub app'}</Td>
                  <Td>{c.validated_at ? <span className="font-semibold text-success">Confirmed</span>
                    : c.booking_id ? <span className="text-danger">Not confirmed{c.validate_error ? ` (${wellhubErrorText(c.validate_error)})` : ''}</span> : 'Not counted'}</Td>
                  {money && <Td className="tabular-nums">{c.validated_at ? eur(c.rate_cents ?? null) : '—'}</Td>}
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      )}
    </>
  );
}

/** Problems to sort out, whatever dates are chosen (last 7 days). */
function Attention({ r, reload }: { r: WellhubReport; reload: () => void }) {
  const toast = useToast();
  const a = r.attention;
  const retry = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast(ok); reload(); } catch (e) { toast(messageFor((e as { code?: string }).code, (e as Error).message), 'error'); reload(); }
  };
  const syncOld = a.last_sync_at ? Date.now() - new Date(a.last_sync_at).getTime() > 30 * 60_000 : false;
  const problems = a.answers_failed.length + a.visits_not_confirmed.length + a.checkins_not_matched.length + a.events_unhandled;
  return (
    <div className="mb-6 space-y-3">
      <div className="card flex flex-wrap gap-x-6 gap-y-1 p-4 text-sm">
        <span><strong>{a.slots_listed}</strong> upcoming classes on Wellhub</span>
        <span>Last update to Wellhub: <strong className={syncOld ? 'text-danger' : ''}>{a.last_sync_at ? fmt.dateTime(a.last_sync_at) : 'never'}</strong></span>
        <span>Last message from Wellhub: <strong>{a.last_event_at ? fmt.dateTime(a.last_event_at) : 'none yet'}</strong></span>
      </div>
      {problems > 0 && (
        <div className="rounded-2xl border-2 border-danger bg-red-50 p-4 text-sm">
          <p className="font-bold">Needs a look (last 7 days)</p>
          {a.answers_failed.length > 0 && <>
            <p className="mt-2 font-semibold">Booking answers Wellhub didn’t receive</p>
            <p className="text-xs text-muted">Wellhub turns a booking down by itself after 15 minutes without an answer.</p>
            <ul className="divide-y divide-danger/20">{a.answers_failed.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>{x.full_name ?? 'Wellhub member'} · {fmt.dateTime(x.requested_at)} · {WELLHUB_STATUS[x.status] ?? x.status}<span className="block text-xs text-muted">{wellhubErrorText(x.error)}</span></span>
                {x.status === 'reserved' && <button className="btn-outline btn-sm" onClick={() => void retry(() => wellhubStaff.retryAnswer(x.id), 'Answer sent to Wellhub')}>Send again</button>}
              </li>))}</ul>
          </>}
          {a.visits_not_confirmed.length > 0 && <>
            <p className="mt-3 font-semibold">Visits Wellhub hasn’t confirmed (not paid yet)</p>
            <p className="text-xs text-muted">
              If “Ask Wellhub again” doesn’t work, confirm the visit by hand on the check-in validation page of the Wellhub Partners Portal.
              Wellhub only accepts a confirmation within 20 minutes of the guest’s check-in on the app.
            </p>
            <ul className="divide-y divide-danger/20">{a.visits_not_confirmed.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>{x.full_name ?? 'Wellhub member'} · {x.title ?? ''} · {fmt.dateTime(x.checked_in_at)}{x.manual ? ' · checked in by staff' : ''}
                  <span className="block text-xs text-muted">{x.manual ? 'Wellhub confirms a visit only after the guest checks in on the Wellhub app. ' : ''}{wellhubErrorText(x.error)}</span></span>
                <button className="btn-outline btn-sm" onClick={() => void retry(() => wellhubStaff.retryCheckIn(x.id), 'Confirmed by Wellhub')}>Ask Wellhub again</button>
              </li>))}</ul>
          </>}
          {a.checkins_not_matched.length > 0 && <>
            <p className="mt-3 font-semibold">Check-ins not counted</p>
            <ul className="divide-y divide-danger/20">{a.checkins_not_matched.map((x) => (
              <li key={x.id} className="py-1.5">{x.full_name ?? 'Wellhub member'} · {fmt.dateTime(x.checked_in_at)} · {WELLHUB_UNMATCHED[x.reason ?? 'unknown']}</li>))}</ul>
          </>}
          {a.events_unhandled > 0 && <p className="mt-3">{a.events_unhandled} message(s) from Wellhub weren’t fully handled. Wellhub resends them; if this stays, check the wellhub-webhook logs in Supabase.</p>}
        </div>
      )}
    </div>
  );
}

/** Rates and payouts: finance admins only. */
function MoneyPanel({ r, reload }: { r: WellhubReport; reload: () => void }) {
  const toast = useToast();
  const f = r.finance!;
  const [rateFrom, setRateFrom] = useState(localDateKey(new Date()));
  const [rate, setRate] = useState('');
  const [rateNote, setRateNote] = useState('');
  const [payMonth, setPayMonth] = useState(addDaysToKey(`${localDateKey(new Date()).slice(0, 7)}-01`, -1).slice(0, 7));
  const [pay, setPay] = useState('');
  const [payVisits, setPayVisits] = useState('');
  const [payNote, setPayNote] = useState('');
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast(ok); reload(); } catch (e) { toast(messageFor((e as Error).message, (e as Error).message), 'error'); } };

  const saveRate = (e: FormEvent) => {
    e.preventDefault();
    const c = parseEurosToCents(rate);
    if (c == null) { toast('Type the amount Wellhub pays per visit, like 8.50', 'error'); return; }
    void act(() => setWellhubRate(rateFrom, c, rateNote), 'Rate saved');
  };
  const savePayout = (e: FormEvent) => {
    e.preventDefault();
    const c = parseEurosToCents(pay);
    if (!/^\d{4}-\d{2}$/.test(payMonth) || c == null) { toast('Pick the month and type the amount Wellhub paid', 'error'); return; }
    const v = payVisits.trim() ? Number(payVisits) : null;
    void act(() => setWellhubPayout(`${payMonth}-01`, c, Number.isInteger(v) ? v : null, payNote), 'Payout saved');
  };

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-2">
      <Section title="What Wellhub pays per visit">
        <form onSubmit={saveRate} className="card grid gap-3 p-4 sm:grid-cols-3">
          <Field label="From"><input className="input" type="date" value={rateFrom} onChange={(e) => setRateFrom(e.target.value)} /></Field>
          <Field label="Per visit (€)"><input className="input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="8.50" /></Field>
          <Field label="Note"><input className="input" value={rateNote} onChange={(e) => setRateNote(e.target.value)} placeholder="Contract 2027" /></Field>
          <button className="btn-primary sm:col-span-3">Save rate</button>
        </form>
        <ul className="mt-3 space-y-1 text-sm">
          {f.rates.length === 0 && <li className="text-muted">No rate yet: estimates show €0 until you add the rate from your Wellhub contract.</li>}
          {f.rates.map((x) => (
            <li key={x.valid_from} className="flex items-center justify-between gap-2">
              <span>From {formatKey(x.valid_from)}: <strong>{eur(x.visit_cents)}</strong>{x.note ? ` · ${x.note}` : ''}</span>
              <button className="text-xs font-semibold text-danger underline" onClick={() => { if (confirm('Remove this rate?')) void act(() => setWellhubRate(x.valid_from, null), 'Rate removed'); }}>Remove</button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Record a Wellhub payout">
        <form onSubmit={savePayout} className="card grid gap-3 p-4 sm:grid-cols-2">
          <Field label="For the month"><input className="input" type="month" value={payMonth} onChange={(e) => setPayMonth(e.target.value)} /></Field>
          <Field label="Amount paid (€)"><input className="input" inputMode="decimal" value={pay} onChange={(e) => setPay(e.target.value)} /></Field>
          <Field label="Visits paid" hint="As on Wellhub’s statement"><input className="input" inputMode="numeric" value={payVisits} onChange={(e) => setPayVisits(e.target.value)} /></Field>
          <Field label="Note"><input className="input" value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Statement ref." /></Field>
          <button className="btn-primary sm:col-span-2">Save payout</button>
        </form>
        <p className="mt-2 text-xs text-muted">Payouts appear in Month by month and in Finance, next to the estimate, so differences stand out.</p>
      </Section>
    </div>
  );
}

/** Wellhub at a glance for the Overview tab, for the same dates. Hidden until there is live Wellhub data. */
export function WellhubOverview({ from, to }: { from: string; to: string }) {
  const rep = useAsync(() => wellhubReport(from, to, 'production'), [from, to]);
  const r = rep.data;
  if (!r || !r.environments.includes('production')) return null;
  const s = r.summary;
  const money = r.can_see_money && r.finance;
  return (
    <div className="mt-8">
      <Section title="Wellhub" actions={<Link to="/admin/wellhub" className="btn-outline btn-sm">Full Wellhub report</Link>}>
        <Link to="/admin/wellhub" className="grid grid-cols-2 gap-3 rounded-2xl transition hover:opacity-90 lg:grid-cols-4" title="Open the full Wellhub report">
          <Stat label="Wellhub visits" value={String(s.attended)} note={`${s.visits_confirmed} confirmed by Wellhub · ${s.walk_ins} walk-ins`} />
          {money
            ? <Stat label="Wellhub earnings (estimate)" value={eur(r.finance!.estimated_cents ?? 0)} note={r.finance!.payouts_cents != null ? `Paid: ${eur(r.finance!.payouts_cents)}` : 'Confirmed visits × your rate'} />
            : <Stat label="Share of attendance" value={pct(s.attended, s.attended + s.member_attendance)} note="Wellhub guests of everyone who came" />}
          <Stat label="Wellhub people" value={String(s.unique_users)} note={`${s.new_users} new · ${s.became_members} became Drop members`} />
          <Stat label="No-shows / late cancels" value={`${s.no_shows} / ${s.late_cancelled}`} note={`${s.rejected} bookings turned down`} />
        </Link>
      </Section>
    </div>
  );
}

/** Wellhub month by month for the Finance tab (live data, all months with Wellhub activity or a payout). */
export function WellhubFinance() {
  const today = localDateKey(new Date());
  const rep = useAsync(() => wellhubReport('2026-01-01', today, 'production'), [today]);
  const r = rep.data;
  if (!r || !r.can_see_money || !r.finance) return null;
  const months = r.by_month.filter((m) => m.visits_confirmed || m.booked || m.payout_cents != null).reverse();
  if (!months.length) return null;
  const paid = months.reduce((n, m) => n + (m.payout_cents ?? 0), 0);
  const est = months.reduce((n, m) => n + (m.estimated_cents ?? 0), 0);
  return (
    <Section title="Wellhub" actions={<Link to="/admin/wellhub" className="btn-outline btn-sm">Rates, payouts and full report</Link>}>
      <Table head={['Month', 'Confirmed visits', 'Estimated', 'Paid by Wellhub', 'Visits paid', 'Difference', 'Note']}>
        {months.map((m) => (
          <tr key={m.month}>
            <Td className="font-semibold">{monthLabel(m.month)}</Td>
            <Td className="tabular-nums">{m.visits_confirmed}</Td>
            <Td className="tabular-nums">{eur(m.estimated_cents ?? 0)}{m.visits_without_rate ? <span className="block text-xs text-danger">{m.visits_without_rate} without a rate</span> : null}</Td>
            <Td className="font-semibold tabular-nums">{eur(m.payout_cents)}</Td>
            <Td className="tabular-nums">{m.payout_visits ?? '—'}</Td>
            <Td className="tabular-nums">{m.payout_cents == null ? '—' : eur(m.payout_cents - (m.estimated_cents ?? 0))}</Td>
            <Td className="text-xs text-muted">{m.payout_note ?? ''}</Td>
          </tr>
        ))}
      </Table>
      <p className="mt-2 text-xs text-muted">
        So far: {eur(paid)} paid by Wellhub, {eur(est)} estimated from confirmed visits. Wellhub pays the studio directly (not through Square),
        so it isn’t in the Drop app sales above. Record each payout in the Wellhub tab when the statement arrives.
      </p>
    </Section>
  );
}
