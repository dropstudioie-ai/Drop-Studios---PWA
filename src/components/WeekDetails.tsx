import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { unwrap } from '../api';
import { useAsync } from '../lib/useAsync';
import { formatPrice } from '../domain/money';
import { fmt } from '../domain/time';
import { PageSpinner, Sheet } from './ui';

export type WeekDetail = 'revenue' | 'new' | 'monthly' | 'today';
interface Details {
  payments: { user_id: string; name: string | null; kind: string; what: string | null; amount_cents: number; at: string }[] | null;
  new_members: { user_id: string; name: string | null; joined: string; moved: boolean; bought: string | null; bookings: number }[];
  monthly: { user_id: string; name: string | null; plan: string | null; price_cents: number | null; status: string; next_billing_on: string | null; periods_paid: number; total_periods: number | null }[];
  today: { session_id: string; title: string; starts_at: string; instructor: string | null; capacity: number; spots_taken: number; people: { name: string | null; status: string; friends: string[] }[] }[];
}
const KIND: Record<string, string> = { membership: 'Memberships', drop_in: 'Drop Ins', ticket: 'Event tickets', rental: 'Studio rental', gift_card: 'Gift cards' };
const TITLE: Record<WeekDetail, string> = { revenue: 'Revenue this week', new: 'New members this week', monthly: 'Monthly members', today: 'Booked today' };
const who = (id: string, name: string | null) => <Link className="font-semibold underline decoration-line underline-offset-2" to={`/admin/customers?user=${id}`}>{name ?? 'Member'}</Link>;

/** The detail behind a "This week" number on the staff home. */
export function WeekDetails({ open, onClose }: { open: WeekDetail; onClose: () => void }) {
  const d = useAsync(async () => unwrap(await supabase.rpc('admin_week_details')) as Details, []);
  const x = d.data;
  return (
    <Sheet open onClose={onClose} title={TITLE[open]}>
      {!x ? <PageSpinner /> : (
        <div className="space-y-4 text-sm">
          {open === 'revenue' && x.payments && (() => {
            const byKind = Object.entries(x.payments.reduce<Record<string, { n: number; c: number }>>((m, p) => { const k = m[p.kind] ?? { n: 0, c: 0 }; m[p.kind] = { n: k.n + 1, c: k.c + p.amount_cents }; return m; }, {}));
            return <>
              <ul className="grid grid-cols-2 gap-2">
                {byKind.map(([k, v]) => <li key={k} className="rounded-2xl bg-canvas p-3"><p className="text-xs font-bold uppercase text-muted">{KIND[k] ?? k}</p><p className="font-display text-xl font-black">{formatPrice(v.c)}</p><p className="text-xs text-muted">{v.n} payment{v.n === 1 ? '' : 's'}</p></li>)}
              </ul>
              <ul className="divide-y divide-line">
                {x.payments.map((p, i) => <li key={i} className="flex justify-between gap-3 py-2"><span>{who(p.user_id, p.name)}<span className="block text-xs text-muted">{p.what ?? KIND[p.kind]} · {fmt.dateTime(p.at)}</span></span><span className="font-semibold tabular-nums">{formatPrice(p.amount_cents)}</span></li>)}
              </ul>
            </>;
          })()}
          {open === 'new' && (
            <>
              <p className="text-muted">{x.new_members.filter((m) => m.moved).length} moved from Glofox · {x.new_members.filter((m) => m.bought).length} bought something · {x.new_members.filter((m) => !m.moved && !m.bought).length} haven’t bought yet</p>
              <ul className="divide-y divide-line">
                {x.new_members.map((m) => <li key={m.user_id} className="py-2">{who(m.user_id, m.name)} <span className="text-xs text-muted">· joined {fmt.dateTime(m.joined)}</span>
                  <span className="block text-xs">{m.moved ? '🔁 Moved from Glofox' : m.bought ? `🛒 Bought: ${m.bought}` : '⏳ Nothing bought yet'}{m.bookings ? ` · ${m.bookings} booking${m.bookings === 1 ? '' : 's'}` : ''}</span></li>)}
              </ul>
            </>
          )}
          {open === 'monthly' && (
            <ul className="divide-y divide-line">
              {x.monthly.map((m) => <li key={m.user_id + (m.plan ?? '')} className="py-2">{who(m.user_id, m.name)} · {m.plan}{m.price_cents ? ` (${formatPrice(m.price_cents)}/month)` : ''}
                <span className="block text-xs text-muted">{m.status === 'past_due' ? '⚠️ Last payment failed' : m.status === 'cancel_scheduled' ? 'Ending (cancelled)' : 'Active'} · {m.periods_paid}{m.total_periods ? ` of ${m.total_periods}` : ''} months paid{m.next_billing_on ? ` · next payment ${fmt.date(m.next_billing_on)}` : ''}</span></li>)}
            </ul>
          )}
          {open === 'today' && (
            x.today.length === 0 ? <p className="text-muted">No classes today.</p> : x.today.map((c) => {
              const friends = c.people.reduce((n, p) => n + p.friends.length, 0);
              return (
                <div key={c.session_id} className="rounded-2xl bg-canvas p-3">
                  <p className="font-bold">{fmt.time(c.starts_at)} · {c.title}{c.instructor ? <span className="font-normal text-muted"> · {c.instructor}</span> : ''}</p>
                  <p className="text-xs text-muted">{c.people.length} booked{friends ? ` + ${friends} friend${friends === 1 ? '' : 's'}` : ''} · {c.spots_taken} of {c.capacity} spots</p>
                  <ul className="mt-1 space-y-0.5">{c.people.map((p, i) => <li key={i}>{p.status === 'attended' ? '✅ ' : p.status === 'no_show' ? '❌ ' : '• '}{p.name}{p.friends.length ? <span className="text-xs text-muted"> +{p.friends.length}: {p.friends.join(', ')}</span> : ''}</li>)}</ul>
                </div>
              );
            })
          )}
        </div>
      )}
    </Sheet>
  );
}
