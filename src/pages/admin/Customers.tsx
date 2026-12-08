import { UNLIMITED_CLASSES, isUnlimited } from '../../domain/plans';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFocus } from '../../lib/focus';
import { endsOn } from '../../domain/subscription';
import { adminMemberEmail, adminRefund, manageSubscription } from '../../lib/payments';
import { messageFor } from '../../domain/messages';
import { supabase, AppError } from '../../lib/supabase';
import { api, unwrap } from '../../api';
import type { Membership, MembershipPlan, Profile } from '../../api/types';
import { useAsync } from '../../lib/useAsync';
import { formatPrice, parseEurosToCents } from '../../domain/money';
import { fmt, formatKey } from '../../domain/time';
import { MembershipCard } from '../../components/MembershipCard';
import { PauseSheet } from '../../components/PauseSheet';
import { ErrorNotice, Field, Notice, PageSpinner, Sheet, Spinner, TestBadge, useToast } from '../../components/ui';
import { Section, Table, Td } from './shared';
import { Avatar } from '../../components/Avatar';
import { MemberPhotoButton } from '../../components/MemberPhotoButton';
import { AdminTeenLinks } from '../../components/AdminTeenLinks';
import { useAuth } from '../../auth/AuthProvider';

export default function AdminCustomers() {
  const [q, setQ] = useState('');
  // ?user=<id> opens a customer directly (used by the "payment to review" email).
  const [search, setSearch] = useSearchParams();
  const selected = search.get('user');
  const setSelected = (id: string | null) => setSearch(id ? { user: id } : {});
  const list = useAsync(async () => {
    let query = supabase.from('profiles').select('*, memberships(id, classes_remaining, expires_at, admin_status)').order('created_at', { ascending: false }).limit(100);
    const term = q.trim().replace(/[%,()]/g, '');
    if (term) query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`);
    return unwrap(await query) as (Profile & { memberships: Pick<Membership, 'id' | 'classes_remaining' | 'expires_at' | 'admin_status'>[] })[];
  }, [q]);

  const shared = useAsync(async () => new Set((unwrap(await supabase.rpc('admin_shared_phone_users')) as string[]) ?? []), []);
  const [queueing, setQueueing] = useState(false);
  const counts = useAsync(async () => unwrap(await supabase.rpc('admin_member_counts')) as { active: number; paused: number; monthly: number; ending: number; cancel_requests: number; total: number }, []);
  if (selected) return <CustomerDetail userId={selected} onBack={() => setSelected(null)} />;

  return (
    <Section title="Members" actions={<button className="btn-accent btn-sm" onClick={() => setQueueing(true)}>📦 Move from old app</button>}>
      {counts.data && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[['✅', 'Active', counts.data.active, 'bg-[#dff5ea] text-success'], ['⏸️', 'Paused', counts.data.paused, 'bg-accent-50 text-accent-600'],
            ['🔁', 'Monthly', counts.data.monthly, 'bg-brand-50 text-brand-700'], ['🗓', 'Ending', counts.data.ending, 'bg-canvas text-ink-soft'],
            ['🚪', 'Asked to cancel', counts.data.cancel_requests, counts.data.cancel_requests ? 'bg-red-50 text-danger' : 'bg-canvas text-ink-soft']].map(([e, l, n, c]) => (
            <div key={l as string} className={`rounded-2xl p-3 ${c}`}><p className="text-xs font-bold uppercase tracking-wide">{e} {l}</p><p className="font-display text-3xl font-black">{n as number}</p></div>
          ))}
          <p className="col-span-2 text-xs text-muted sm:col-span-5">Active = can book now (classes left, not paused). {counts.data.total} accounts in total.</p>
        </div>
      )}
      {queueing && <QueueMoveSheet onClose={() => setQueueing(false)} onDone={() => { setQueueing(false); list.reload(); }} />}
      <input className="input mb-3 w-full md:max-w-md" type="search" placeholder="Search name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.loading && !list.data ? <PageSpinner /> : list.error ? <ErrorNotice error={list.error} /> : (
        <>
          {/* Phone: tap a member card */}
          <ul className="space-y-2 md:hidden">
            {list.data?.length === 0 && <li className="card p-6 text-center text-sm text-muted">No members found.</li>}
            {list.data?.map((p) => (
              <li key={p.id}>
                <button onClick={() => setSelected(p.id)} className="card flex w-full items-center gap-3 p-3 text-left active:bg-canvas">
                  <Avatar path={p.avatar_path} name={p.full_name} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{p.full_name || '—'}</span>
                    <span className="block truncate text-xs text-muted">{p.email}{p.phone ? ` · ${p.phone}` : ''}</span>
                    <span className="mt-1 flex flex-wrap gap-1 text-[11px]">
                      <span className="chip bg-canvas capitalize">{p.role}</span>
                      <span className="chip bg-brand-50 text-brand-700">{availableClasses(p.memberships)} classes</span>
                      {!p.avatar_path && <span className="chip bg-accent-50">No photo</span>}
                      {shared.data?.has(p.id) && <span className="chip bg-red-50 text-danger">Shared mobile</span>}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-muted">›</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
        <Table head={['Name', 'Email', 'Role', 'Classes available', 'Joined', '']} empty={!list.data?.length}>
          {list.data?.map((p) => {
            const available = availableClasses(p.memberships);
            return (
              <tr key={p.id} className="cursor-pointer hover:bg-canvas" onClick={() => setSelected(p.id)}>
                <Td className="font-semibold"><span className="flex items-center gap-2"><Avatar path={p.avatar_path} name={p.full_name} size={28} />{p.full_name || '—'}{!p.avatar_path && <span className="chip bg-accent-50 text-xs font-medium">No photo</span>}{shared.data?.has(p.id) && <span className="chip bg-red-50 text-xs font-medium text-danger">Shared mobile</span>}</span></Td>
                <Td>{p.email}</Td>
                <Td className="capitalize">{p.role}</Td>
                <Td className="tabular-nums">{available}</Td>
                <Td>{fmt.date(p.created_at)}</Td>
                <Td><button className="btn-sm btn-ghost" onClick={() => setSelected(p.id)}>Open</button></Td>
              </tr>
            );
          })}
        </Table>
          </div>
        </>
      )}
    </Section>
  );
}

function availableClasses(ms: Pick<Membership, 'classes_remaining' | 'expires_at' | 'admin_status'>[]) {
  const now = new Date();
  return ms.filter((m) => m.admin_status === 'valid' && (!m.expires_at || new Date(m.expires_at) > now)).reduce((n, m) => n + Math.min(m.classes_remaining, UNLIMITED_CLASSES), 0);
}

interface LedgerRow { id: number; membership_id: string; delta: number; balance_after: number; kind: string; reason: string | null; created_at: string }
interface PaymentRow { id: string; amount_cents: number; currency: string; provider: string; status: string; is_test: boolean; created_at: string; completed_at: string | null; provider_payment_ref: string | null; plan_snapshot: { plan_name: string }; review_reason: string | null; failure_reason: string | null }

function CustomerDetail({ userId, onBack }: { userId: string; onBack: () => void }) {
  const toast = useToast();
  const { canViewFinance } = useAuth();
  const data = useAsync(async () => {
    const [profile, memberships, bookings, styles, ledger, payments, allowance, plans, subscriptions] = await Promise.all([
      api.profile(userId),
      api.myMemberships(userId),
      api.myBookings(userId),
      unwrap(await supabase.from('dance_styles').select('*').order('sort_order')),
      unwrap(await supabase.from('credit_transactions').select('*').eq('user_id', userId).order('id', { ascending: false }).limit(100)) as LedgerRow[],
      unwrap(await supabase.from('payments').select('*').eq('user_id', userId).order('created_at', { ascending: false })) as PaymentRow[],
      api.pauseAllowance(userId),
      unwrap(await supabase.from('membership_plans').select('*').order('sort_order')) as MembershipPlan[],
      api.mySubscriptions(userId),
    ]);
    const sharedPhone = (unwrap(await supabase.rpc('admin_shared_phone', { p_user_id: userId })) ?? []) as { id: string; full_name: string; email: string | null }[];
    const oldApp = profile?.email ? ((unwrap(await supabase.from('old_app_members').select('plan, status, next_payment_on, end_on, price_cents, moved_at').ilike('email', profile.email).limit(1)) as OldAppRecord[])[0] ?? null) : null;
    const cancelReq = ((unwrap(await supabase.from('cancel_requests').select('id, subscription_id, reason, rating, created_at').eq('user_id', userId).eq('status', 'pending').limit(1)) as CancelReq[])[0] ?? null);
    const held = profile?.email ? ((unwrap(await supabase.from('old_app_pending_moves').select('email, classes, renew_on, old_plan, held_at, applied_at, declined_at').ilike('email', profile.email).not('held_at', 'is', null).is('applied_at', null).is('declined_at', null).limit(1)) as HeldMove[])[0] ?? null) : null;
    return { profile, memberships, bookings, styles, ledger, payments, allowance, plans, subscriptions, sharedPhone, oldApp, held, cancelReq };
  }, [userId]);

  const [adjusting, setAdjusting] = useState<Membership | null>(null);
  const [pausing, setPausing] = useState<Membership | null>(null);
  const [selling, setSelling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState<Membership | null>(null);
  const [moving, setMoving] = useState(false);

  if (data.loading && !data.data) return <PageSpinner />;
  if (data.error) return <ErrorNotice error={data.error} />;
  const d = data.data!;

  async function resume(m: Membership) {
    const reason = window.prompt('Reason for ending the pause:');
    if (reason === null) return;
    try {
      await api.resume(m.id, reason || 'Admin resumed');
      if (m.subscription_id) await manageSubscription('sync_billing', m.subscription_id).catch(() => {});
      toast('Pause ended.');
      void data.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function reinstate(m: Membership) {
    const reason = window.prompt(`Reinstate ${m.plan_name}? Reason (saved in the audit log):`);
    if (!reason?.trim()) return;
    try {
      unwrap(await supabase.rpc('admin_reinstate_membership', { p_membership_id: m.id, p_reason: reason }));
      toast('Membership reinstated.');
      void data.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function subAction(action: 'cancel' | 'undo_cancel', subscriptionId: string) {
    try {
      const r = await manageSubscription(action, subscriptionId);
      toast(action === 'cancel' ? `Cancelled. It ends on ${r.ends_on ?? 'the end of the paid month'}; no further payments.` : 'Cancellation undone. Payments continue as normal.');
      void data.reload();
    } catch (e) {
      const code = (e as { code?: string }).code ?? (e as Error).message;
      toast(messageFor(code, (e as Error).message), 'error');
    }
  }

  async function endNow(subscriptionId: string, planName: string) {
    const reason = window.prompt(`Stop ${planName} from the next payment date (no more payments)? Reason, e.g. "Asked at reception" (saved in the audit log):`);
    if (!reason?.trim()) return;
    try {
      const r = await manageSubscription('end_now', subscriptionId, reason);
      toast(`Done: no more payments. The membership ends on ${r.ends_on}.`);
      void data.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function refund(p: PaymentRow) {
    const full = (p.amount_cents / 100).toFixed(2);
    const amount = window.prompt(`Refund how much of €${full} for ${p.plan_snapshot?.plan_name}? (e.g. ${full})`, full);
    if (amount === null) return;
    const cents = Math.round(Number(amount.replace(',', '.')) * 100);
    if (!(cents > 0 && cents <= p.amount_cents)) { toast('Enter an amount up to the payment amount.', 'error'); return; }
    const reason = window.prompt('Reason for the refund (saved in the audit log and sent to Square):');
    if (!reason?.trim()) return;
    try {
      await adminRefund(p.id, cents, reason);
      toast(`Refund of €${(cents / 100).toFixed(2)} sent to Square. It appears here once Square confirms it. Adjust their classes if needed.`);
      void data.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function cancelCheckout(p: PaymentRow) {
    if (!window.confirm(`Cancel this unfinished checkout for ${p.plan_snapshot?.plan_name}? Nothing has been paid on it. The member can start a new one at any time.`)) return;
    try {
      unwrap(await supabase.rpc('admin_cancel_checkout', { p_payment_id: p.id }));
      toast('Checkout cancelled.');
      void data.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function resolveReview(p: PaymentRow) {
    const note = window.prompt('What did you do? (e.g. "Refunded in Square, removed 3 classes") — saved in the audit log');
    if (!note?.trim()) return;
    try {
      unwrap(await supabase.rpc('admin_resolve_payment_review', { p_payment_id: p.id, p_note: note }));
      toast('Marked as reviewed.');
      void data.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function setAccess(level: string) {
    if (level === 'manager' || level === 'full_admin') {
      const label = level === 'manager' ? 'a Manager: runs classes, members, bookings and events, but sees no revenue, payments, refunds or earnings' : 'a Full admin, with access to everything including money';
      if (!window.confirm(`Make ${d.profile.full_name || 'this person'} ${label}?`)) return;
      try {
        unwrap(await supabase.rpc('admin_set_access', { p_user_id: userId, p_level: level }));
        toast('Access updated. They’ll see the change next time they open the app.');
        void data.reload();
      } catch (e) {
        toast((e as Error).message, 'error');
      }
      return;
    }
    await setRole(level as Profile['role']);
  }

  async function setRole(role: Profile['role']) {
    if (!window.confirm(`Change role to ${role}?`)) return;
    try {
      unwrap(await supabase.rpc('admin_set_role', { p_user_id: userId, p_role: role }));
      toast(role === 'instructor'
        ? 'Now an instructor. Next: Admin → Instructors → Edit their name → choose this account under App login, so they see their classes.'
        : 'Role updated.');
      void data.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  return (
    <>
      <button className="mb-4 text-sm font-semibold text-brand-700" onClick={onBack}>← All members</button>
      {d.sharedPhone.length > 0 && (
        <div className="mb-4"><Notice tone="warn">
          <strong>Same mobile number as {d.sharedPhone.length === 1 ? 'another account' : `${d.sharedPhone.length} other accounts`}:</strong>{' '}
          {d.sharedPhone.map((o, i) => <span key={o.id}>{i > 0 && ', '}<a className="underline" href={`?user=${o.id}`}>{o.full_name || o.email}</a></span>)}.
          This can be a second account used to get the Intro Offer again (the app now blocks that), or family sharing a phone.
        </Notice></div>
      )}
      <div className="card mb-6 overflow-hidden">
        <div className="flex flex-wrap items-center gap-4 border-b border-line p-5">
          <Avatar path={d.profile.avatar_path} name={d.profile.full_name} size={72} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-2xl font-black">{d.profile.full_name || d.profile.email}</h2>
            <p className="text-sm text-muted">Member since {fmt.date(d.profile.created_at)} · <span className="capitalize">{d.profile.role}</span></p>
          </div>
          <Link className="btn-outline btn-sm w-full sm:w-auto" to={`/2026?user=${d.profile.id}`}>🎁 Their 2026</Link>
          <button className="btn-primary btn-sm w-full sm:w-auto" onClick={() => setEditing(true)}>Edit profile</button>
        </div>
        <dl className="grid gap-x-6 gap-y-3 p-5 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <Info label="Email">{d.profile.email ? <a className="text-brand-700 underline" href={`mailto:${d.profile.email}`}>{d.profile.email}</a> : '—'}</Info>
          <Info label="Phone">{d.profile.phone ? <a className="text-brand-700 underline" href={`tel:${d.profile.phone.replace(/\s/g, '')}`}>{d.profile.phone}</a> : '—'}</Info>
          <Info label="Date of birth">{d.profile.date_of_birth ? `${formatKey(d.profile.date_of_birth, { day: 'numeric', month: 'long', year: 'numeric' })} (${ageOn(d.profile.date_of_birth)})` : '—'}</Info>
          <Info label="Classes available">{availableClasses(d.memberships)}</Info>
          <Info label={`Pause days used in ${d.allowance.year}`}>{d.allowance.used_days} of {d.allowance.max_days}</Info>
          <Info label="Profile photo">{d.profile.avatar_path ? 'Added' : <span className="text-danger">Missing (needed to book)</span>}</Info>
          <Info label="Notifications">{[d.profile.notify_email !== false && 'Email', d.profile.notify_push !== false && 'Phone'].filter(Boolean).join(' + ') || 'Off'}</Info>
          <Info label="Marketing emails">{d.profile.marketing_opt_in ? 'Yes' : 'No'}</Info>
          <Info label="Bookings">{d.bookings.filter((b) => b.status === 'attended').length} attended · {d.bookings.filter((b) => b.status === 'booked').length} upcoming</Info>
        </dl>
        <AdminTeenLinks userId={d.profile.id} />
        <div className="flex flex-wrap items-end gap-2 border-t border-line bg-canvas p-4">
          {canViewFinance && (
            <label className="text-sm"><span className="label">Access</span>
              <select className="input" value={d.profile.role === 'admin' ? (d.profile.finance_access ? 'full_admin' : 'manager') : d.profile.role}
                onChange={(e) => void setAccess(e.target.value)}>
                <option value="customer">Member</option>
                <option value="instructor">Instructor</option>
                <option value="manager">Manager (admin, no money info)</option>
                <option value="full_admin">Full admin</option>
              </select>
            </label>
          )}
          <button className="btn-sm btn-outline" onClick={() => setSelling(true)}>Record in-studio sale</button>
        </div>
      </div>

      {d.subscriptions.length > 0 && (
        <Section title="Monthly memberships">
          <ul className="space-y-2 md:hidden">
            {d.subscriptions.map((s) => {
              const ends = endsOn(s);
              return (
                <li key={s.id} className="card space-y-2 p-4 text-sm">
                  <p className="font-bold">{s.plan_snapshot.plan_name} · {formatPrice(s.plan_snapshot.price_cents, s.plan_snapshot.currency)}/month</p>
                  <p className="text-muted">
                    <span className="capitalize">{s.status === 'cancel_scheduled' ? 'ending' : s.status === 'past_due' ? 'payment failed' : s.status === 'ended' ? `ended (${s.end_reason ?? '—'})` : s.status}</span>
                    {' · '}{s.periods_paid} of {s.total_periods} paid
                    {s.next_billing_on ? ` · next ${formatKey(s.next_billing_on)}` : ''}{ends ? ` · ends ${formatKey(ends)}` : ''}
                  </p>
                    <div className="flex flex-wrap gap-1">
                      {(s.status === 'active' || s.status === 'past_due') && (
                        <button className="btn-sm btn-outline" onClick={() => { if (window.confirm(`Cancel ${s.plan_snapshot.plan_name}? Same as the member cancelling: it ends at the end of the paid month (72-hour rule applies).`)) void subAction('cancel', s.id); }}>Cancel</button>
                      )}
                      {s.status === 'cancel_scheduled' && !s.provider_cancel_sent_at && (
                        <button className="btn-sm btn-outline" onClick={() => void subAction('undo_cancel', s.id)}>Undo cancel</button>
                      )}
                      {s.status !== 'ended' && !s.provider_cancel_sent_at && s.next_billing_on && (
                        <button className="btn-sm btn-ghost text-danger" onClick={() => void endNow(s.id, s.plan_snapshot.plan_name)}>Stop payments now</button>
                      )}
                    </div>
                </li>
              );
            })}
          </ul>
          <div className="hidden md:block">
          <Table head={['Plan', 'Status', 'Payments', 'Next payment', 'Ends', '']} empty={false}>
            {d.subscriptions.map((s) => {
              const ends = endsOn(s);
              return (
                <tr key={s.id}>
                  <Td className="font-semibold">{s.plan_snapshot.plan_name} · {formatPrice(s.plan_snapshot.price_cents, s.plan_snapshot.currency)}/month</Td>
                  <Td>{s.status === 'cancel_scheduled' ? 'ending' : s.status === 'past_due' ? 'payment failed' : s.status === 'ended' ? `ended (${s.end_reason ?? '—'})` : s.status}</Td>
                  <Td>{s.periods_paid} of {s.total_periods}</Td>
                  <Td>{s.next_billing_on ? formatKey(s.next_billing_on) : '—'}</Td>
                  <Td>{ends ? formatKey(ends) : '—'}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {(s.status === 'active' || s.status === 'past_due') && (
                        <button className="btn-sm btn-outline" onClick={() => { if (window.confirm(`Cancel ${s.plan_snapshot.plan_name}? Same as the member cancelling: it ends at the end of the paid month (72-hour rule applies).`)) void subAction('cancel', s.id); }}>Cancel</button>
                      )}
                      {s.status === 'cancel_scheduled' && !s.provider_cancel_sent_at && (
                        <button className="btn-sm btn-outline" onClick={() => void subAction('undo_cancel', s.id)}>Undo cancel</button>
                      )}
                      {s.status !== 'ended' && !s.provider_cancel_sent_at && s.next_billing_on && (
                        <button className="btn-sm btn-ghost text-danger" onClick={() => void endNow(s.id, s.plan_snapshot.plan_name)}>Stop payments now</button>
                      )}
                    </div>
                  </Td>
                </tr>
              );
            })}
          </Table>
          </div>
          <p className="mt-2 text-xs text-muted">Members can cancel themselves in the app (at least 72 hours before a payment). “Cancel” does the same for them (the 72-hour rule applies). “Stop payments now” cancels from the next payment date whatever the notice, e.g. when they ask by email or at reception. To pause, use Pause on the membership below; the payment date moves back by the paused days.</p>
        </Section>
      )}

      {d.cancelReq && <CancelRequestCard req={d.cancelReq} onDone={() => void data.reload()} />}
      {d.held && <HeldFocus><HeldMoveCard held={d.held} onDone={() => void data.reload()} /></HeldFocus>}
      {d.oldApp && !d.held && (
        <div className={`mb-6 rounded-2xl border-2 p-4 ${d.oldApp.moved_at ? 'border-success/40 bg-[#dff5ea]' : 'border-accent-500 bg-accent-50'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold">{d.oldApp.moved_at ? '✅ Moved from the old app' : '📦 In the old app'}: {d.oldApp.plan}</p>
              <p className="text-sm text-ink-soft">{d.oldApp.status}{d.oldApp.next_payment_on ? ` · renews ${fmt.date(d.oldApp.next_payment_on)}` : d.oldApp.end_on ? ` · ends ${fmt.date(d.oldApp.end_on)}` : ''}{d.oldApp.moved_at ? ` · moved ${fmt.date(d.oldApp.moved_at)}` : ''}</p>
            </div>
            {!d.oldApp.moved_at && <button className="btn-accent btn-sm" onClick={() => setMoving(true)}>Move to the new app</button>}
          </div>
        </div>
      )}
      {moving && d.oldApp && <MoveSheet userId={userId} name={d.profile?.full_name ?? 'this member'} old={d.oldApp} onClose={() => setMoving(false)} onDone={() => { setMoving(false); void data.reload(); }} />}

      <Section title="Memberships">
        <div className="grid gap-4 lg:grid-cols-2">
          {d.memberships.length === 0 && <p className="text-sm text-muted">No memberships.</p>}
          {d.memberships.map((m) => (
            <div key={m.id}>
              <MembershipCard m={m} styles={d.styles} reminderDays={0} />
              <MembershipActions m={m} monthly={d.subscriptions.some((x) => x.id === m.subscription_id && x.status !== 'ended')}
                onPause={() => setPausing(m)} onResume={() => void resume(m)} onAdjust={() => setAdjusting(m)}
                onCancel={() => setCancelling(m)} onReinstate={() => void reinstate(m)} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Bookings">
        <Table head={['Class', 'When', 'Status', 'Booked']} empty={!d.bookings.length}>
          {d.bookings.slice(0, 50).map((b) => (
            <tr key={b.id}>
              <Td className="font-semibold">{b.session?.title}</Td>
              <Td>{b.session && fmt.dateTime(b.session.starts_at)}</Td>
              <Td>{b.status.replace('_', ' ')}{b.class_restored ? ' (returned)' : ''}{b.cancel_reason ? ` — ${b.cancel_reason}` : ''}</Td>
              <Td>{fmt.dateTime(b.booked_at)}</Td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section title="Class allowance history">
        <Table head={['When', 'Change', 'Balance', 'Type', 'Reason']} empty={!d.ledger.length}>
          {d.ledger.map((l) => (
            <tr key={l.id}>
              <Td>{fmt.dateTime(l.created_at)}</Td>
              <Td className={`tabular-nums font-semibold ${l.delta > 0 ? 'text-success' : 'text-danger'}`}>{l.delta > 0 ? `+${l.delta}` : l.delta}</Td>
              <Td className="tabular-nums">{l.balance_after}</Td>
              <Td>{l.kind.replace(/_/g, ' ')}</Td>
              <Td>{l.reason ?? ''}</Td>
            </tr>
          ))}
        </Table>
      </Section>

      {canViewFinance && <Section title="Payments">
        {d.payments.some((p) => p.review_reason) && (
          <div className="mb-3"><Notice tone="warn">
            A payment was made on a checkout that had already been replaced or cancelled. It was accepted. If the member now has two of the
            same purchase (for example a second Intro Offer), refund one in the Square Dashboard and adjust their classes, then tap <strong>Mark reviewed</strong>.
          </Notice></div>
        )}
        <Table head={['Created', 'Plan', 'Amount', 'Provider', 'Status', 'Reference', '']} empty={!d.payments.length}>
          {d.payments.map((p) => (
            <tr key={p.id}>
              <Td>{fmt.dateTime(p.created_at)}</Td>
              <Td>{p.plan_snapshot?.plan_name}</Td>
              <Td className="tabular-nums">{formatPrice(p.amount_cents, p.currency, { forceDecimals: true })}</Td>
              <Td>{p.provider} {p.is_test && <TestBadge />}</Td>
              <Td>
                {p.status === 'pending' ? 'unfinished' : p.status}
                {p.failure_reason && <span className="block text-xs text-muted">{p.failure_reason}</span>}
                {p.review_reason && <span className="chip mt-1 bg-accent-100 text-ink">Needs review</span>}
              </Td>
              <Td className="max-w-40 truncate text-xs">{p.provider_payment_ref ?? '—'}</Td>
              <Td>
                {p.status === 'pending' && <button className="btn-sm btn-ghost text-danger" onClick={() => void cancelCheckout(p)}>Cancel checkout</button>}
                {p.review_reason && <button className="btn-sm btn-ghost" onClick={() => void resolveReview(p)}>Mark reviewed</button>}
                {p.status === 'succeeded' && p.provider === 'square' && p.amount_cents > 0 && (
                  <button className="btn-sm btn-ghost" onClick={() => void refund(p)}>Refund</button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Section>}

      {editing && <EditMemberSheet profile={d.profile} onClose={() => setEditing(false)} onDone={() => { setEditing(false); void data.reload(); }} onPhoto={() => void data.reload()} />}
      {cancelling && <CancelMembershipSheet m={cancelling} onClose={() => setCancelling(null)} onDone={(n) => { setCancelling(null); toast(`Membership cancelled${n ? ` and ${n} upcoming booking${n === 1 ? '' : 's'} cancelled` : ''}. The member has been told.`); void data.reload(); }} />}
      {adjusting && <AdjustSheet m={adjusting} onClose={() => setAdjusting(null)} onDone={() => { toast('Classes updated.'); void data.reload(); }} />}
      {pausing && <PauseSheet membership={pausing} allowance={d.allowance} adminOverride onClose={() => setPausing(null)} onDone={() => { const sub = pausing?.subscription_id; if (sub) void manageSubscription('sync_billing', sub).catch(() => {}); toast(sub ? 'Membership paused. The next payment moves back by the paused days.' : 'Membership paused.'); void data.reload(); }} />}
      {selling && <ManualSaleSheet userId={userId} plans={d.plans} styles={d.styles as { id: string; name: string }[]} onClose={() => setSelling(false)} onDone={() => { toast('Sale recorded.'); void data.reload(); }} />}
    </>
  );
}

function AdjustSheet({ m, onClose, onDone }: { m: Membership; onClose: () => void; onDone: () => void }) {
  const [delta, setDelta] = useState(1);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet open onClose={onClose} title="Grant or revoke classes">
      <p className="text-sm">{m.plan_name} — {isUnlimited(m.classes_total) ? 'unlimited classes' : <>currently {m.classes_remaining} of {m.classes_total} remaining</>}.</p>
      <div className="mt-4 space-y-3">
        <Field label="Change" hint="Positive to grant, negative to revoke."><input className="input" type="number" value={delta} onChange={(e) => setDelta(Number(e.target.value))} /></Field>
        <Field label="Reason (required, recorded in audit log)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {error && <ErrorNotice error={error} />}
        <button className="btn-primary w-full" disabled={busy || !delta || !reason.trim()} onClick={async () => {
          setBusy(true);
          try {
            unwrap(await supabase.rpc('admin_adjust_classes', { p_membership_id: m.id, p_delta: delta, p_reason: reason }));
            onDone();
            onClose();
          } catch (e) {
            setError(e instanceof AppError ? e.message : (e as Error).message);
            setBusy(false);
          }
        }}>{busy && <Spinner />}{delta > 0 ? `Grant ${delta}` : `Revoke ${Math.abs(delta)}`}</button>
      </div>
    </Sheet>
  );
}

function ManualSaleSheet({ userId, plans, styles, onClose, onDone }: {
  userId: string; plans: MembershipPlan[]; styles: { id: string; name: string }[]; onClose: () => void; onDone: () => void;
}) {
  const [planId, setPlanId] = useState(plans.find((p) => p.is_active)?.id ?? '');
  const plan = plans.find((p) => p.id === planId);
  const [amount, setAmount] = useState(plan ? (plan.price_cents / 100).toFixed(2) : '');
  const [styleId, setStyleId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open onClose={onClose} title="Record in-studio sale">
      <Notice tone="info">Use this for real payments taken at the desk (cash or card terminal). It creates a membership and a “manual” payment record.</Notice>
      <div className="mt-4 space-y-3">
        <Field label="Plan"><select className="input" value={planId} onChange={(e) => { setPlanId(e.target.value); const p = plans.find((x) => x.id === e.target.value); if (p) setAmount((p.price_cents / 100).toFixed(2)); }}>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatPrice(p.price_cents)}{p.is_active ? '' : ' (disabled)'}</option>)}
        </select></Field>
        {plan?.style_access === 'single' && (
          <Field label="Dance style"><select className="input" value={styleId} onChange={(e) => setStyleId(e.target.value)}><option value="">Choose…</option>{styles.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        )}
        <Field label="Amount received (€)"><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Note (e.g. 'Cash, receipt #123')"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {error && <ErrorNotice error={error} />}
        <button className="btn-primary w-full" disabled={busy || !reason.trim() || !planId} onClick={async () => {
          const cents = parseEurosToCents(amount);
          if (cents === null) return setError('Enter a valid amount.');
          setBusy(true);
          try {
            unwrap(await supabase.rpc('admin_record_manual_sale', { p_user_id: userId, p_plan_id: planId, p_selected_style_id: styleId || null, p_amount_cents: cents, p_reason: reason }));
            onDone();
            onClose();
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}>{busy && <Spinner />}Record sale</button>
      </div>
    </Sheet>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-bold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 break-words font-semibold">{children}</dd>
    </div>
  );
}

function ageOn(dob: string) {
  const [y, m, d] = dob.split('-').map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return `${age} years`;
}

/** Admin: edit a member's details. Email changes also update their sign-in. */
function EditMemberSheet({ profile, onClose, onDone, onPhoto }: { profile: Profile; onClose: () => void; onDone: () => void; onPhoto: () => void }) {
  const [photo, setPhoto] = useState(profile.avatar_path);
  const toast = useToast();
  const [f, setF] = useState({
    full_name: profile.full_name ?? '', email: profile.email ?? '', phone: profile.phone ?? '', dob: profile.date_of_birth ?? '',
    marketing: profile.marketing_opt_in, notifyEmail: profile.notify_email !== false, notifyPush: profile.notify_push !== false, removePhoto: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailChanged = f.email.trim().toLowerCase() !== (profile.email ?? '').toLowerCase();

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (emailChanged) {
        if (!window.confirm(`Change ${profile.full_name || 'this member'}’s login email to ${f.email.trim()}? They’ll sign in with the new address from now on.`)) { setBusy(false); return; }
        await adminMemberEmail(profile.id, f.email.trim());
      }
      unwrap(await supabase.rpc('admin_update_member', {
        p_user_id: profile.id, p_full_name: f.full_name, p_phone: f.phone || null, p_date_of_birth: f.dob || null,
        p_marketing_opt_in: f.marketing, p_notify_email: f.notifyEmail, p_notify_push: f.notifyPush, p_remove_photo: f.removePhoto,
      }));
      toast('Profile saved.');
      onDone();
    } catch (e) {
      const code = (e as { code?: string }).code ?? (e as Error).message;
      setError(messageFor(code, (e as Error).message));
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title="Edit profile">
      <div className="space-y-3">
        <div className="flex items-center gap-3 rounded-xl bg-canvas p-3">
          <Avatar path={photo} name={profile.full_name} size={64} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">Profile photo</p>
            <p className="text-xs text-muted">{photo ? 'Shown at check-in. Only the member and staff can see it.' : 'Missing: take it now or upload one (needed from their second booking).'}</p>
          </div>
          <MemberPhotoButton memberId={profile.id} name={profile.full_name} hasPhoto={!!photo} onSaved={(p) => { setPhoto(p); setF((x) => ({ ...x, removePhoto: false })); onPhoto(); }} />
        </div>
        <Field label="Full name"><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} autoComplete="off" /></Field>
        <Field label="Email (login)" hint={emailChanged ? 'This changes the email they log in with.' : undefined}>
          <input className="input" type="email" inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="off" />
        </Field>
        <Field label="Phone"><input className="input" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="off" /></Field>
        <Field label="Date of birth"><input className="input" type="date" max={new Date().toISOString().slice(0, 10)} value={f.dob} onChange={(e) => setF({ ...f, dob: e.target.value })} /></Field>
        <fieldset className="space-y-2 rounded-xl bg-canvas p-3 text-sm">
          <legend className="sr-only">Preferences</legend>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={f.notifyEmail} onChange={(e) => setF({ ...f, notifyEmail: e.target.checked })} />Email reminders and receipts</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={f.notifyPush} onChange={(e) => setF({ ...f, notifyPush: e.target.checked })} />Phone notifications</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={f.marketing} onChange={(e) => setF({ ...f, marketing: e.target.checked })} />Marketing emails</label>
          {photo && (
            <label className="flex items-center gap-2 text-danger"><input type="checkbox" className="h-5 w-5" checked={f.removePhoto} onChange={(e) => setF({ ...f, removePhoto: e.target.checked })} />Remove profile photo (they’ll need to add a new one to book)</label>
          )}
        </fieldset>
        <p className="text-xs text-muted">Changes are saved in the audit log.</p>
        {error && <ErrorNotice error={error} />}
        <button className="btn-primary w-full" disabled={busy || !f.full_name.trim()} onClick={() => void save()}>{busy && <Spinner />}Save changes</button>
      </div>
    </Sheet>
  );
}

function MembershipActions({ m, monthly, onPause, onResume, onAdjust, onCancel, onReinstate }: {
  m: Membership; monthly: boolean;
  onPause: () => void; onResume: () => void; onAdjust: () => void; onCancel: () => void; onReinstate: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const pause = (m.pauses ?? []).filter((p) => !p.is_cancelled && p.ends_on >= today).sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0];
  const cancelled = m.admin_status === 'cancelled';
  const live = !cancelled && (m.state === 'active' || m.state === 'paused' || m.state === 'pending_activation');
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {cancelled ? (
        <>
          <span className="chip bg-red-50 text-danger">Cancelled by the studio</span>
          <button className="btn-sm btn-outline" onClick={onReinstate}>Reinstate</button>
        </>
      ) : (
        <>
          {live && (pause
            ? <button className="btn-sm btn-outline" onClick={onResume}>{pause.starts_on <= today ? 'Unpause now' : 'Remove scheduled pause'}</button>
            : <button className="btn-sm btn-outline" onClick={onPause}>Pause</button>)}
          <button className="btn-sm btn-outline" onClick={onAdjust}>Grant / revoke classes</button>
          {monthly
            ? <span className="self-center text-xs text-muted">Monthly: cancel under Monthly memberships above</span>
            : live && <button className="btn-sm btn-ghost text-danger" onClick={onCancel}>Cancel membership</button>}
        </>
      )}
    </div>
  );
}

function CancelMembershipSheet({ m, onClose, onDone }: { m: Membership; onClose: () => void; onDone: (bookingsCancelled: number) => void }) {
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet open onClose={onClose} title={`Cancel ${m.plan_name}?`}>
      <div className="space-y-3">
        <Notice tone="warn">
          The membership stops working straight away ({m.classes_remaining} class{m.classes_remaining === 1 ? '' : 'es'} left will be lost) and any upcoming bookings made with it are cancelled.
          This doesn’t refund money: if a refund is due, use Refund under Payments. You can reinstate it later.
        </Notice>
        <Field label="Reason (saved in the audit log)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Moving abroad, asked at reception" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={notify} onChange={(e) => setNotify(e.target.checked)} />Tell the member by email and phone</label>
        {error && <ErrorNotice error={error} />}
        <button className="btn-danger w-full" disabled={busy || !reason.trim()} onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = unwrap(await supabase.rpc('admin_cancel_membership', { p_membership_id: m.id, p_reason: reason, p_notify: notify })) as { bookings_cancelled: number };
            onDone(r.bookings_cancelled);
          } catch (e) {
            const code = (e as { code?: string }).code ?? (e as Error).message;
            setError(messageFor(code, (e as Error).message));
            setBusy(false);
          }
        }}>{busy && <Spinner />}Cancel membership</button>
      </div>
    </Sheet>
  );
}

interface OldAppRecord { plan: string | null; status: string | null; next_payment_on: string | null; end_on: string | null; price_cents: number | null; moved_at: string | null }

/** Move a member from the old app: classes left, for any class, valid until their old-app renew date. Sends the welcome email. */
function MoveSheet({ userId, name, old, onClose, onDone }: { userId: string; name: string; old: OldAppRecord; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const unlimited = /unlimited/i.test(old.plan ?? '');
  const [classes, setClasses] = useState('');
  const [renew, setRenew] = useState(old.next_payment_on ?? old.end_on ?? '');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = unwrap(await supabase.rpc('admin_move_old_member', { p_user_id: userId, p_classes: unlimited ? null : Number(classes), p_renew_on: renew, p_plan_code: null })) as { plan: string; expires_at: string };
      toast(`Moved: ${r.plan}, valid until ${fmt.date(new Date(new Date(r.expires_at).getTime() - 1).toISOString())}. Welcome email sent.`);
      onDone();
    } catch (e) { toast(messageFor((e as Error).message), 'error'); setBusy(false); }
  }
  return (
    <Sheet open onClose={onClose} title={`Move ${name} to the new app`}>
      <div className="space-y-4">
        <p className="text-sm text-ink-soft">Old app: <strong>{old.plan}</strong>. Check their <strong>Credits</strong> tab in the old app for the classes left.</p>
        {!unlimited && <Field label="Classes left in the old app"><input className="input" type="number" min={1} max={50} value={classes} onChange={(e) => setClasses(e.target.value)} /></Field>}
        <Field label="Valid until (their old-app renew date)" hint="Their classes work for any class until the end of this day. Nothing renews automatically."><input className="input" type="date" value={renew} onChange={(e) => setRenew(e.target.value)} /></Field>
        <Notice tone="info">They get a welcome email, and a pop-up in the app asking them to add their photo, answer the survey and rate the new app. Then cancel their plan in Glofox before {renew ? fmt.date(renew) : 'the renew date'} (the email tells them the studio does it).</Notice>
        <button className="btn-primary w-full" disabled={busy || !renew || (!unlimited && !(Number(classes) >= 1))} onClick={() => void go()}>{busy ? <Spinner /> : `Move ${unlimited ? 'Unlimited' : `${classes || '…'} classes`}`}</button>
      </div>
    </Sheet>
  );
}

/** Move someone from the old app by email: now if they have an account, otherwise automatically when they sign up. */
function QueueMoveSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [unlimited, setUnlimited] = useState(false);
  const [classes, setClasses] = useState('');
  const [renew, setRenew] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = unwrap(await supabase.rpc('admin_queue_move', { p_email: email.trim(), p_classes: unlimited ? null : Number(classes), p_renew_on: renew, p_plan_code: unlimited ? 'unlimited' : null, p_old_plan: null })) as { moved: boolean };
      toast(r.moved ? 'Moved now: they already had an account. Welcome email sent.' : 'Saved: it happens automatically when they sign up with this email.');
      onDone();
    } catch (e) { toast(messageFor((e as Error).message), 'error'); setBusy(false); }
  }
  return (
    <Sheet open onClose={onClose} title="Move a member from the old app">
      <div className="space-y-4">
        <p className="text-sm text-ink-soft">Use the email they have in the old app. If they haven’t signed up yet, it’s applied the moment they do.</p>
        <Field label="Their email"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} />Unlimited plan</label>
        {!unlimited && <Field label="Classes left in the old app"><input className="input" type="number" min={1} max={50} value={classes} onChange={(e) => setClasses(e.target.value)} /></Field>}
        <Field label="Valid until (their old-app renew or expiry date)"><input className="input" type="date" value={renew} onChange={(e) => setRenew(e.target.value)} /></Field>
        <button className="btn-primary w-full" disabled={busy || !email.includes('@') || !renew || (!unlimited && !(Number(classes) >= 1))} onClick={() => void go()}>{busy ? <Spinner /> : 'Move'}</button>
      </div>
    </Sheet>
  );
}

/** /admin/customers?user=…#held: scroll to and highlight the move waiting for approval. */
function HeldFocus({ children }: { children: React.ReactNode }) {
  const focus = useFocus('held', true);
  return <div id="held" className={`mb-6 ${focus}`}>{children}</div>;
}

interface HeldMove { email: string; classes: number | null; renew_on: string | null; old_plan: string | null; held_at: string }

/** "Manually added" Glofox credits: nothing moves until an admin approves (with classes and a date) or declines. */
function HeldMoveCard({ held, onDone }: { held: HeldMove; onDone: () => void }) {
  const toast = useToast();
  const [classes, setClasses] = useState(String(held.classes ?? ''));
  const [renew, setRenew] = useState(held.renew_on && held.renew_on >= new Date().toISOString().slice(0, 10) ? held.renew_on : new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const decide = async (approve: boolean) => {
    if (!approve && !confirm('Decline? Nothing is added to their account.')) return;
    setBusy(true);
    try {
      unwrap(await supabase.rpc('admin_decide_held_move', { p_email: held.email, p_approve: approve, p_classes: approve ? Number(classes) : null, p_renew_on: approve ? renew : null }));
      toast(approve ? 'Approved: classes added and welcome email sent.' : 'Declined.');
      onDone();
    } catch (e) { toast(messageFor((e as Error).message), 'error'); setBusy(false); }
  };
  return (
    <div className="mb-6 rounded-2xl border-2 border-accent-500 bg-accent-50 p-4">
      <p className="font-bold">⏸ On hold: Glofox credits waiting for your OK</p>
      <p className="mt-1 text-sm text-ink-soft">In Glofox: <strong>{held.classes ?? '?'} manually added credit{held.classes === 1 ? '' : 's'}</strong>{held.renew_on ? `, expiring ${fmt.date(held.renew_on)}` : ', no expiry date'}{held.old_plan ? ` (${held.old_plan})` : ''}. Signed up {fmt.date(held.held_at)}. Nothing has been added yet.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field label="Classes"><input className="input w-24" type="number" min={1} max={100} value={classes} onChange={(e) => setClasses(e.target.value)} /></Field>
        <Field label="Valid until"><input className="input" type="date" value={renew} onChange={(e) => setRenew(e.target.value)} /></Field>
        <button className="btn-primary" disabled={busy || !(Number(classes) >= 1) || !renew} onClick={() => void decide(true)}>{busy ? <Spinner /> : 'Approve'}</button>
        <button className="btn-outline" disabled={busy} onClick={() => void decide(false)}>Decline</button>
      </div>
    </div>
  );
}

interface CancelReq { id: string; subscription_id: string; reason: string | null; rating: number | null; created_at: string }

/** A member asked to cancel their monthly membership: approve (stops future payments, Square too) or decline. */
function CancelRequestCard({ req, onDone }: { req: CancelReq; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const decide = async (approve: boolean) => {
    const note = prompt(approve ? 'Note for them (optional)' : 'Why are you declining? (they’ll see this)');
    if (note === null) return;
    setBusy(true);
    try {
      if (approve) await manageSubscription('cancel', req.subscription_id);
      unwrap(await supabase.rpc('admin_decide_cancel_request', { p_id: req.id, p_approve: approve, p_note: note || null }));
      toast(approve ? 'Cancelled: no more payments. They’ve been emailed.' : 'Declined. They’ve been emailed.');
      onDone();
    } catch (e) { toast(messageFor((e as { code?: string }).code ?? (e as Error).message), 'error'); setBusy(false); }
  };
  return (
    <div className="mb-6 rounded-2xl border-2 border-danger bg-red-50 p-4">
      <p className="font-bold">🚪 Asked to cancel their monthly membership · {fmt.date(req.created_at)}</p>
      {req.rating && <p className="mt-1 text-sm">Their rating: {'⭐'.repeat(req.rating)} ({req.rating}/5)</p>}
      {req.reason && <p className="mt-1 text-sm text-ink-soft">“{req.reason}”</p>}
      <p className="mt-1 text-xs text-muted">Approving cancels it the usual way: no more payments, and they keep their classes until the end of the month they’ve paid for. Cancellations need 72 hours’ notice before a payment, so decide soon.</p>
      <div className="mt-3 flex gap-2">
        <button className="btn-danger btn-sm" disabled={busy} onClick={() => void decide(true)}>{busy ? <Spinner className="h-4 w-4" /> : 'Approve cancellation'}</button>
        <button className="btn-outline btn-sm" disabled={busy} onClick={() => void decide(false)}>Decline</button>
      </div>
    </div>
  );
}
