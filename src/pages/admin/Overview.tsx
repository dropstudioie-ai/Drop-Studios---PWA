import { ticketChoices } from '../../lib/ticketChoices';
import { adminRefund } from '../../lib/payments';
import { useAuth } from '../../auth/AuthProvider';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { unwrap } from '../../api';
import { useAsync } from '../../lib/useAsync';
import { formatPrice } from '../../domain/money';
import { addDaysToKey, fmt, localDateKey } from '../../domain/time';
import { ErrorNotice, Notice, PageSpinner, useToast } from '../../components/ui';
import { Section, Table, Td } from './shared';
import { useFocus } from '../../lib/focus';
import { SurveyResults } from './SurveyResults';
import { RecapStats } from './RecapStats';
import { REVIEW_FROM } from '../../lib/yearReview';
import { WellhubOverview } from './Wellhub';
import { DetailsProvider, useDetails, type DetailKind } from './OverviewDetails';

interface Analytics {
  revenue_cents: number;
  sales: number;
  test_payments_excluded: number;
  sales_by_plan: { plan_name: string; plan_code: string; sales: number; revenue_cents: number }[];
  intro_conversion: { intro_customers: number; converted: number; rate: number } | null;
  membership_usage: { finished_memberships: number; avg_classes_used: number; avg_classes_available: number; expired_with_unused_classes: number; repeat_purchase_rate: number } | null;
  classes: { sessions: number; capacity: number; booked: number; occupancy_rate: number; cancellations: number; late_cancellations: number; no_shows: number; cancelled_by_studio: number } | null;
  attended_classes: number;
  unmarked_past_bookings: number;
  revenue_per_attended_class_cents: number | null;
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function Stat({ label, value, note, onClick }: { label: string; value: string | null; note?: string; onClick?: () => void }) {
  const Box = onClick ? 'button' : 'div';
  return (
    <Box type={onClick ? 'button' : undefined} onClick={onClick}
      className={`card p-4 text-left ${onClick ? 'cursor-pointer transition hover:shadow-md hover:ring-2 hover:ring-brand-600/30 focus-visible:ring-2 focus-visible:ring-brand-600' : ''}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      {value === null
        ? <p className="mt-1 text-lg font-semibold text-muted">No data yet</p>
        : <p className="mt-1 font-display text-2xl font-black text-ink">{value}</p>}
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
      {onClick && <p className="mt-2 text-xs font-semibold text-brand-600">See details →</p>}
    </Box>
  );
}

// Temporary: lets the team preview "Your Drop 2026" before it opens to members. Disappears when it opens.
const SAMPLE_MEMBER = 'a68e49fc-c7a3-4d79-a8de-8b0246cd647c'; // the member with the most classes in 2026
function YearReviewPreview() {
  if (localDateKey(new Date()) >= REVIEW_FROM) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl bg-ink p-4 text-white">
      <span className="text-3xl">🎁</span>
      <div className="min-w-[12rem] flex-1">
        <p className="font-black">Preview “Your Drop 2026”</p>
        <p className="text-sm text-white/70">Members see it from 20 December. Tap through to the last screen for the dancing video.</p>
      </div>
      <Link to={`/2026?user=${SAMPLE_MEMBER}`} className="btn-accent">See a top dancer’s</Link>
      <Link to="/admin/customers" className="btn border-2 border-white/30 text-white hover:bg-white/10">Pick a member</Link>
    </div>
  );
}

export default function Overview() {
  const { canViewFinance } = useAuth();
  return <DetailsProvider>{canViewFinance ? <SalesOverview /> : <ManagerOverview />}</DetailsProvider>;
}

function ManagerOverview() {
  const links: [string, string][] = [['Members', '/admin/customers'], ['Timetable', '/admin/timetable'], ['Bookings', '/admin/bookings'], ['Wellhub', '/admin/wellhub'], ['Events', '/admin/events'],
    ['Instructors', '/admin/instructors'], ['Styles', '/admin/styles'], ['Audit log', '/admin/audit'], ['Settings', '/admin/settings']];
  return (
    <div>
      <YearReviewPreview />
      <RecapStats />
      <SurveyResults />
      <p className="max-w-2xl text-sm text-ink-soft">You’re a <strong>Manager</strong>: you can run classes, members, bookings and events. Sales, payments, refunds and earnings are only visible to full admins.</p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {links.map(([label, to]) => <Link key={to} to={to} className="card p-4 text-center font-semibold hover:shadow-md">{label}</Link>)}
      </div>
      <ManagerWellhub />
    </div>
  );
}

/** Managers: the last 30 days of Wellhub (counts only; money stays with full admins). */
function ManagerWellhub() {
  const today = localDateKey(new Date());
  return <WellhubOverview from={addDaysToKey(today, -29)} to={today} />;
}

function SalesOverview() {
  const today = localDateKey(new Date());
  const [from, setFrom] = useState(addDaysToKey(today, -29));
  const [to, setTo] = useState(today);
  const a = useAsync(async () => unwrap(await supabase.rpc('admin_analytics', { p_from: from, p_to: to })) as Analytics, [from, to]);
  const tickets = useAsync(async () => unwrap(await supabase.rpc('admin_ticket_sales', { p_from: from, p_to: to })) as {
    tickets_sold: number; ticket_revenue_cents: number; drop_ins_sold: number; drop_in_revenue_cents: number; refunds_to_review: number;
  }, [from, to]);
  const t = tickets.data;

  const d = a.data;
  const openDetails = useDetails();
  const show = (kind: DetailKind, title: string, planCode?: string) => () => openDetails({ kind, title, from, to, planCode });
  const maxRevenue = Math.max(1, ...(d?.sales_by_plan.map((p) => p.revenue_cents) ?? [1]));

  return (
    <>
      <YearReviewPreview />
      <RecapStats />
      <SurveyResults />
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="text-sm"><span className="label">From</span><input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm"><span className="label">To</span><input type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {a.loading && !d ? <PageSpinner /> : a.error ? <ErrorNotice error={a.error} onRetry={a.reload} /> : d && (
        <>
          <CancelRequests />
          <HeldMoves />
          <PaymentsToReview />
          <UnfinishedCheckouts />
          <CancelledPaidClasses />
          <PendingRentalRefunds />
          {d.test_payments_excluded > 0 && <div className="mb-4"><Notice tone="test">{d.test_payments_excluded} TEST payment(s) in this period are excluded from all revenue figures.</Notice></div>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Revenue" onClick={show('revenue', 'Payments')} value={formatPrice(d.revenue_cents, 'EUR', { forceDecimals: true })}
              note={t && (t.tickets_sold + t.drop_ins_sold) > 0
                ? `${d.sales - t.tickets_sold - t.drop_ins_sold} memberships · ${t.drop_ins_sold} Drop Ins · ${t.tickets_sold} tickets`
                : `${d.sales} membership sales`} />
            <Stat label="Revenue / attended class" onClick={show('attended', 'Attendance by class')} value={d.revenue_per_attended_class_cents === null ? null : formatPrice(d.revenue_per_attended_class_cents, 'EUR', { forceDecimals: true })}
              note={d.unmarked_past_bookings ? `${d.unmarked_past_bookings} past bookings not marked attended yet` : `${d.attended_classes} attended`} />
            <Stat label="Class occupancy" onClick={show('occupancy', 'Class occupancy')} value={d.classes ? pct(d.classes.occupancy_rate) : null} note={d.classes ? `${d.classes.booked} of ${d.classes.capacity} spots, ${d.classes.sessions} classes` : 'No past classes in range'} />
            <Stat label="Intro conversion" onClick={show('intro', 'Intro offer buyers')} value={d.intro_conversion ? pct(d.intro_conversion.rate) : null}
              note={d.intro_conversion ? `${d.intro_conversion.converted} of ${d.intro_conversion.intro_customers} bought again` : 'No intro sales in range'} />
            <Stat label="Avg classes used" onClick={show('usage', 'Finished memberships')} value={d.membership_usage ? `${d.membership_usage.avg_classes_used} / ${d.membership_usage.avg_classes_available}` : null}
              note={d.membership_usage ? `${d.membership_usage.finished_memberships} finished memberships` : 'No finished memberships yet'} />
            <Stat label="Repeat purchase rate" onClick={show('repeat', 'Finished memberships: did they buy again?')} value={d.membership_usage ? pct(d.membership_usage.repeat_purchase_rate) : null} />
            <Stat label="Expired with unused classes" onClick={show('unused', 'Expired with unused classes')} value={d.membership_usage ? String(d.membership_usage.expired_with_unused_classes) : null} />
            <Stat label="Cancellations" onClick={show('cancellations', 'Cancellations and no-shows')} value={d.classes ? String(d.classes.cancellations) : null}
              note={d.classes ? `${d.classes.late_cancellations} late · ${d.classes.no_shows} no-shows · ${d.classes.cancelled_by_studio} ${d.classes.cancelled_by_studio === 1 ? 'class' : 'classes'} cancelled by studio` : undefined} />
          </div>

          {t && (t.tickets_sold > 0 || t.drop_ins_sold > 0) && (
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Drop Ins" onClick={show('drop_ins', 'Drop Ins')} value={String(t.drop_ins_sold)} note={`${formatPrice(t.drop_in_revenue_cents, 'EUR', { forceDecimals: true })} revenue`} />
              <Stat label="Workshop tickets" onClick={show('tickets', 'Workshop tickets')} value={String(t.tickets_sold)} note={`${formatPrice(t.ticket_revenue_cents, 'EUR', { forceDecimals: true })} revenue`} />
            </div>
          )}

          <WellhubOverview from={from} to={to} />

          <div className="mt-8">
            <Section title="Revenue by plan">
              {d.sales_by_plan.length === 0 ? <p className="text-sm text-muted">No sales in this period.</p> : (
                <>
                  <ul className="card space-y-3 p-4" aria-label="Revenue by plan">
                    {d.sales_by_plan.map((p) => (
                      <li key={p.plan_code} role="button" tabIndex={0} onClick={show('plan', p.plan_name, p.plan_code)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && show('plan', p.plan_name, p.plan_code)()}
                        className="-mx-2 cursor-pointer rounded-lg px-2 py-1 hover:bg-canvas grid grid-cols-[8rem_1fr_4.5rem] items-center gap-3 text-sm sm:grid-cols-[12rem_1fr_5rem]"
                        title={`${p.plan_name}: ${formatPrice(p.revenue_cents, 'EUR', { forceDecimals: true })} from ${p.sales} sales`}>
                        <span className="truncate font-semibold text-ink-soft">{p.plan_name}</span>
                        <span className="h-4 rounded-r bg-canvas">
                          <span className="block h-4 rounded-r-[4px] bg-brand-600" style={{ width: `${(p.revenue_cents / maxRevenue) * 100}%` }} />
                        </span>
                        <span className="text-right tabular-nums font-semibold text-ink">{formatPrice(p.revenue_cents)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3">
                    <Table head={['Plan', 'Sales', 'Revenue']}>
                      {d.sales_by_plan.map((p) => (
                        <tr key={p.plan_code} className="cursor-pointer hover:bg-canvas" onClick={show('plan', p.plan_name, p.plan_code)}><Td className="font-semibold text-brand-600 underline">{p.plan_name}</Td><Td className="tabular-nums">{p.sales}</Td><Td className="tabular-nums">{formatPrice(p.revenue_cents, 'EUR', { forceDecimals: true })}</Td></tr>
                      ))}
                    </Table>
                  </div>
                </>
              )}
            </Section>
          </div>
        </>
      )}
    </>
  );
}

/** Cancelled paid classes: waiting for the member to choose (credit or refund), and refunds to do in Square. */
function CancelledPaidClasses() {
  const toast = useToast();
  const list = useAsync(() => ticketChoices.open(), []);
  const rows = list.data ?? [];
  const focus = useFocus('refunds', rows.length > 0);
  if (!rows.length) return null;
  const act = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); list.reload(); } catch (e) { toast((e as Error).message, 'error'); } };
  return (
    <div id="refunds" className={`mb-6 ${focus} rounded-2xl border-2 border-accent-500 bg-accent-50 p-4`}>
      <p className="font-bold">Cancelled paid classes</p>
      <ul className="mt-2 divide-y divide-accent-500/30 text-sm">
        {rows.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><Link className="font-semibold underline" to={`/admin/customers?user=${c.user_id}`}>{c.member?.full_name ?? 'Member'}</Link> · {c.class_title}, {fmt.dateTime(c.class_starts_at)} · {formatPrice(c.amount_cents, 'EUR')}
              <span className="block text-xs text-muted">{c.status === 'waiting' ? 'Waiting for them to choose a class credit or a refund (asked by email and in the app)' : c.status === 'refund_requested' ? '💶 They cancelled their Drop In and ask for a refund: approve (refunds their card) or decline (they get a class credit)' : c.status === 'refund_sent' ? `⏳ Refund sent to Square${c.refund_sent_at ? ` on ${fmt.date(c.refund_sent_at)}` : ''}. Pending until Square confirms it (usually within a day); it then closes by itself.` : '⚠️ Chose a refund: not refunded yet. Press Refund now to return the money to their card.'}</span></span>
            {c.status === 'refund_requested' ? (
              <span className="flex gap-2">
                <button className="btn-primary btn-sm" onClick={() => void act(async () => {
                  if (!confirm(`Refund ${formatPrice(c.amount_cents, 'EUR')} to ${c.member?.full_name ?? 'this member'}'s card?`)) throw new Error('Not refunded');
                  await adminRefund(c.payment_id, c.amount_cents, `Drop In cancelled by member: ${c.class_title}`);
                  await ticketChoices.decideRefund(c.id, true);
                }, 'Refund sent to Square and member told')}>Approve &amp; refund</button>
                <button className="btn-outline btn-sm" onClick={() => void act(() => ticketChoices.decideRefund(c.id, false, prompt('Note for them (optional)') ?? undefined), 'Declined: class credit given and member told')}>Decline (give credit)</button>
              </span>
            ) : c.status === 'waiting' ? (
              <span className="flex gap-2">
                <button className="btn-outline btn-sm" onClick={() => void act(() => ticketChoices.adminChoose(c.id, true), 'Class credit given (valid 1 month)')}>Give credit</button>
                <button className="btn-ghost btn-sm" onClick={() => void act(() => ticketChoices.adminChoose(c.id, false), 'Marked as refund')}>They want a refund</button>
              </span>
            ) : c.status === 'refund' ? (
              <button className="btn-primary btn-sm" onClick={() => void act(async () => {
                if (!confirm(`Refund ${formatPrice(c.amount_cents, 'EUR')} to ${c.member?.full_name ?? 'this member'}'s card now?`)) throw new Error('Not refunded');
                await adminRefund(c.payment_id, c.amount_cents, `Class cancelled by the studio: ${c.class_title}`);
                await ticketChoices.refundSent(c.id);
              }, 'Refund sent to Square and member told')}>Refund {formatPrice(c.amount_cents, 'EUR')} now</button>
            ) : <span className="chip bg-white text-muted">Pending</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RentalRefund { booking_id: string; renter: string; starts_at: string; ends_at: string; refund_cents: number; refund_status: 'pending' | 'failed'; cancelled_at: string }

/** Cancelled studio rentals with a refund due: nothing is refunded until the owner presses Refund now. */
function PendingRentalRefunds() {
  const toast = useToast();
  const list = useAsync(async () => unwrap(await supabase.rpc('admin_pending_rental_refunds')) as RentalRefund[], []);
  const rows = list.data ?? [];
  const focus = useFocus('rental-refunds', rows.length > 0);
  if (!rows.length) return null;
  const send = async (r: RentalRefund) => {
    if (!confirm(`Refund ${formatPrice(r.refund_cents, 'EUR')} to ${r.renter}'s card now?`)) return;
    try {
      const { error } = await supabase.functions.invoke('admin-refund', { body: { rental_booking_id: r.booking_id } });
      if (error) throw error;
      toast('Refund sent to Square and renter told'); list.reload();
    } catch (e) { toast((e as Error).message || 'Refund failed', 'error'); list.reload(); }
  };
  return (
    <div id="rental-refunds" className={`mb-6 ${focus} rounded-2xl border-2 border-accent-500 bg-accent-50 p-4`}>
      <p className="font-bold">Studio rental refunds</p>
      <ul className="mt-2 divide-y divide-accent-500/30 text-sm">
        {rows.map((r) => (
          <li key={r.booking_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><span className="font-semibold">{r.renter}</span> · {fmt.dateTime(r.starts_at)} · {formatPrice(r.refund_cents, 'EUR')}
              <span className="block text-xs text-muted">{r.refund_status === 'failed' ? 'The last attempt failed. Try again, or refund it in Square.' : `Cancelled ${fmt.date(r.cancelled_at)}, 7+ days before. Not refunded yet: it only goes out when you press Refund now.`}</span></span>
            <button className="btn-primary btn-sm" onClick={() => void send(r)}>Refund {formatPrice(r.refund_cents, 'EUR')} now</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const REVIEW_REASON: Record<string, string> = {
  paid_after_cancel: 'Paid after the booking had already been cancelled (the hold ran out). Check they have a booking or a credit, or refund them.',
  rental_slot_lost: 'Paid for a studio rental, but someone else took one of the slots. Move them or refund that date.',
};

const KIND_LABEL: Record<string, string> = { membership: 'Membership', drop_in: 'Drop In', ticket: 'Event ticket', rental: 'Studio rental', gift_card: 'Gift card' };

/** Payments someone started in the last 2 days but didn't finish: what it was, and whether they paid after all. */
function UnfinishedCheckouts() {
  const toast = useToast();
  const list = useAsync(async () => {
    const since = new Date(Date.now() - 2 * 864e5).toISOString();
    const rows = unwrap(await supabase.from('payments').select('id, kind, amount_cents, currency, created_at, user_id, plan_snapshot, member:profiles!payments_user_id_fkey(full_name, email, phone)')
      .eq('status', 'pending').gte('created_at', since).order('created_at', { ascending: false })) as unknown as
      { id: string; kind: string; amount_cents: number; currency: string; created_at: string; user_id: string; plan_snapshot: { plan_name?: string } | null; member: { full_name: string | null; email: string | null; phone: string | null } | null }[];
    if (!rows.length) return [];
    const paid = unwrap(await supabase.from('payments').select('user_id, kind, amount_cents, created_at').eq('status', 'succeeded').in('user_id', [...new Set(rows.map((r) => r.user_id))]).gte('created_at', since)) as
      { user_id: string; kind: string; amount_cents: number; created_at: string }[];
    return rows.map((r) => ({ ...r, paidAfter: paid.some((p) => p.user_id === r.user_id && p.kind === r.kind && p.created_at > r.created_at) }));
  }, []);
  const rows = list.data ?? [];
  const focus = useFocus('unfinished', rows.length > 0);
  if (!rows.length) return null;
  const clear = async (id: string, who: string) => {
    if (!confirm(`Clear ${who}’s unfinished checkout? Nothing was paid on it. If it was holding a class spot, the spot is released.`)) return;
    try { unwrap(await supabase.rpc('admin_cancel_checkout', { p_payment_id: id })); toast('Cleared'); list.reload(); } catch (e) { toast((e as Error).message, 'error'); }
  };
  return (
    <div id="unfinished" className={`mb-6 ${focus} rounded-2xl border-2 border-accent-500 bg-accent-50 p-4`}>
      <p className="font-bold">🛒 Unfinished checkouts (last 2 days)</p>
      <p className="text-xs text-muted">Someone opened the payment page but didn’t pay. Nothing was charged. They clear by themselves after 2 days.</p>
      <ul className="mt-2 divide-y divide-accent-500/30 text-sm">
        {rows.map((r) => {
          const who = r.member?.full_name ?? 'Member';
          return (
            <li key={r.id} className="space-y-1 py-3">
              <p><Link className="font-semibold underline" to={`/admin/customers?user=${r.user_id}`}>{who}</Link> · {r.plan_snapshot?.plan_name ?? KIND_LABEL[r.kind] ?? r.kind} · {formatPrice(r.amount_cents, r.currency)} · started {fmt.dateTime(r.created_at)}</p>
              {r.paidAfter
                ? <p className="font-semibold text-success">✅ They paid for it straight after (a second attempt went through). Nothing to do: you can clear this one.</p>
                : <p className="text-ink-soft">⚠️ They haven’t paid yet. They may have changed their mind or had a card problem. You could get in touch{r.member?.phone ? <>: <a className="font-semibold text-brand-700" href={`tel:${r.member.phone.replace(/\s/g, '')}`}>{r.member.phone}</a></> : ''}{r.member?.email ? <> · <a className="text-brand-700" href={`mailto:${r.member.email}`}>{r.member.email}</a></> : ''}.</p>}
              <button className="btn-outline btn-sm" onClick={() => void clear(r.id, who)}>Clear</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Payments flagged by the system: open the member to sort it, then mark it reviewed. */
function PaymentsToReview() {
  const toast = useToast();
  const list = useAsync(async () => unwrap(await supabase.from('payments').select('id, amount_cents, currency, kind, created_at, review_reason, user_id, plan_snapshot, member:profiles!payments_user_id_fkey(full_name)').not('review_reason', 'is', null).order('created_at')) as unknown as
    { id: string; amount_cents: number; currency: string; kind: string; created_at: string; review_reason: string; user_id: string; plan_snapshot: { plan_name?: string } | null; member: { full_name: string | null } | null }[], []);
  const rows = list.data ?? [];
  const focus = useFocus('review', rows.length > 0);
  if (!rows.length) return null;
  const resolve = async (id: string) => {
    const note = prompt('What did you do? (e.g. “She’s booked for Wed 2 Dec”, “Refunded”)');
    if (note === null) return;
    try { unwrap(await supabase.rpc('admin_resolve_payment_review', { p_payment_id: id, p_note: note || 'Reviewed' })); toast('Marked reviewed'); list.reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  return (
    <div id="review" className={`mb-6 ${focus} rounded-2xl border-2 border-danger bg-red-50 p-4`}>
      <p className="font-bold">💳 Payments to review</p>
      <ul className="mt-2 divide-y divide-danger/20 text-sm">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><Link className="font-semibold underline" to={`/admin/customers?user=${p.user_id}`}>{p.member?.full_name ?? 'Member'}</Link> · {p.plan_snapshot?.plan_name ?? p.kind} · {formatPrice(p.amount_cents, p.currency)} · {fmt.date(p.created_at)}
              <span className="block text-xs text-muted">{REVIEW_REASON[p.review_reason] ?? p.review_reason}</span></span>
            <span className="flex gap-2">
              <Link className="btn-outline btn-sm" to={`/admin/customers?user=${p.user_id}`}>Open member</Link>
              <button className="btn-primary btn-sm" onClick={() => void resolve(p.id)}>Mark reviewed</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}


/** Old-app members whose move waits for the owner's OK (manually added credits): open them to decide. */
function HeldMoves() {
  const list = useAsync(async () => {
    const held = unwrap(await supabase.from('old_app_pending_moves').select('email, classes, renew_on, old_plan, held_at').not('held_at', 'is', null).is('applied_at', null).is('declined_at', null).order('held_at')) as { email: string; classes: number | null; renew_on: string | null; old_plan: string | null; held_at: string }[];
    if (!held.length) return [];
    const people = unwrap(await supabase.from('profiles').select('id, full_name, email').in('email', held.map((h) => h.email))) as { id: string; full_name: string | null; email: string }[];
    return held.map((h) => ({ ...h, person: people.find((p) => p.email.toLowerCase() === h.email.toLowerCase()) ?? null }));
  }, []);
  const rows = list.data ?? [];
  const focus = useFocus('held', rows.length > 0);
  if (!rows.length) return null;
  return (
    <div id="held" className={`mb-6 ${focus} rounded-2xl border-2 border-accent-500 bg-accent-50 p-4`}>
      <p className="font-bold">⏸ Old-app members waiting for your OK (manually added credits)</p>
      <ul className="mt-2 divide-y divide-accent-500/30 text-sm">
        {rows.map((h) => (
          <li key={h.email} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><strong>{h.person?.full_name ?? h.email}</strong> · {h.old_plan ?? 'Old app'}{h.classes != null ? ` · ${h.classes} classes` : ''}{h.renew_on ? ` · renews ${fmt.date(h.renew_on)}` : ''}</span>
            {h.person && <Link className="btn-primary btn-sm" to={`/admin/customers?user=${h.person.id}#held`}>Approve or decline</Link>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Members asking to cancel: open their page to approve or decline. */
function CancelRequests() {
  const list = useAsync(async () => unwrap(await supabase.from('cancel_requests').select('id, user_id, reason, rating, created_at, member:profiles!cancel_requests_user_id_fkey(full_name)').eq('status', 'pending').order('created_at')) as unknown as
    { id: string; user_id: string; reason: string | null; rating: number | null; created_at: string; member: { full_name: string | null } | null }[], []);
  const rows = list.data ?? [];
  const focus = useFocus('cancels', rows.length > 0);
  if (!rows.length) return null;
  return (
    <div id="cancels" className={`mb-6 ${focus} rounded-2xl border-2 border-danger bg-red-50 p-4`}>
      <p className="font-bold">🚪 Members asking to cancel</p>
      <ul className="mt-2 divide-y divide-danger/20 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><strong>{r.member?.full_name ?? 'Member'}</strong> · asked {fmt.date(r.created_at)}{r.rating ? ` · ${'⭐'.repeat(r.rating)}` : ''}{r.reason && <span className="block text-xs text-muted">“{r.reason}”</span>}</span>
            <Link className="btn-primary btn-sm" to={`/admin/customers?user=${r.user_id}`}>Review</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
