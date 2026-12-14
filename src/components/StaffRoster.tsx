import { isUnlimited } from '../domain/plans';
import { useBackToClose } from '../lib/useBackToClose';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { MemberMatch, RosterEntry, WellhubRosterEntry } from '../api/types';
import { useAsync } from '../lib/useAsync';
import { supabase, AppError } from '../lib/supabase';
import { unwrap } from '../api';
import { fmt, ordinal } from '../domain/time';
import { Avatar } from './Avatar';
import QRCode from 'qrcode';
import { ALERT_REASON, checkin, type CheckInAlert } from '../lib/checkin';
import { Celebration } from './Celebration';
import { MemberPhotoButton } from './MemberPhotoButton';
import { TeenBadge, TeenRosterInfo } from './TeenRosterInfo';
import { RosterMemberProfile } from './RosterMemberProfile';
import { CancelSessionSheet, EditSessionSheet } from './SessionAdminSheets';
import { ErrorNotice, Notice, PageSpinner, Sheet, Spinner, useToast } from './ui';
import { wellhubStaff } from '../lib/wellhub';
import { messageFor } from '../domain/messages';

const KIND_LABEL: Record<RosterEntry['kind'], string> = { membership: 'Membership', drop_in: 'Drop In', ticket: 'Ticket', staff: 'Instructor · free' };
const STATUS_LABEL: Record<string, string> = {
  booked: 'Booked', attended: 'Attended', no_show: 'No-show', pending_payment: 'Paying now…',
};

/**
 * Class list for instructors and admins: who's coming (with photo), who is new,
 * whose birthday it is, attendance, and adding a member who's at the door.
 */
export function StaffRoster({ sessionId, onClose, onChanged, isAdmin = false, startWithQr = false }: {
  sessionId: string;
  startWithQr?: boolean;
  onClose: () => void;
  onChanged?: () => void;
  isAdmin?: boolean;
}) {
  const toast = useToast();
  const roster = useAsync(() => api.roster(sessionId), [sessionId]);
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [qr, setQr] = useState(startWithQr);
  const [openId, setOpenId] = useState<string | null>(null);
  const r = roster.data;
  const started = r ? new Date(r.starts_at).getTime() - 3_600_000 <= Date.now() : false;

  async function mark(b: RosterEntry, status: 'attended' | 'no_show') {
    try {
      await api.setAttendance(b.booking_id, b.status === status ? 'booked' : status);
      await roster.reload();
    } catch (e) {
      toast(e instanceof AppError ? e.message : (e as Error).message, 'error');
    }
  }

  async function cancel(b: RosterEntry) {
    const reason = window.prompt(`Reason for cancelling ${b.full_name}'s booking (recorded in the audit log):`);
    if (!reason?.trim()) return;
    const restore = b.kind === 'membership' ? window.confirm('Return the class to their membership?') : false;
    try {
      unwrap(await supabase.rpc('admin_cancel_booking', { p_booking_id: b.booking_id, p_reason: reason, p_restore: restore }));
      toast('Booking cancelled.');
      await roster.reload();
      onChanged?.();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  const friendsCount = r?.bookings.reduce((n, b) => n + (b.guests?.length ?? b.guest_count ?? 0), 0) ?? 0;
  const birthdays = r?.bookings.filter((b) => b.is_birthday) ?? [];
  const newcomers = r?.bookings.filter((b) => b.is_new) ?? [];
  const here = r?.bookings.filter((b) => b.status === 'attended') ?? [];
  const noShows = r?.bookings.filter((b) => b.status === 'no_show') ?? [];
  const waiting = r?.bookings.filter((b) => b.status === 'booked' || b.status === 'pending_payment') ?? [];
  const wellhub = r?.wellhub ?? [];

  return (
    <Sheet open onClose={onClose} title={r?.title ?? 'Class list'}>
      {roster.loading && !r ? <PageSpinner /> : roster.error ? <ErrorNotice error={roster.error} onRetry={roster.reload} /> : r && openId && r.bookings.some((x) => x.booking_id === openId) ? (
        <RosterMemberProfile b={r.bookings.find((x) => x.booking_id === openId)!} isAdmin={isAdmin} canMark={started}
          onBack={() => setOpenId(null)} onMark={(st) => void mark(r.bookings.find((x) => x.booking_id === openId)!, st)} onPhotoSaved={() => void roster.reload()} />
      ) : r && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-canvas p-4">
            <div>
              <p className="font-semibold">{fmt.weekdayLong(r.starts_at)} · {fmt.time(r.starts_at)}–{fmt.time(r.ends_at)}</p>
              <p className="text-sm text-ink-soft">{r.booked_count} of {r.capacity} booked{bookedBreakdown(r.booked_count, friendsCount, wellhub.length)}{r.status === 'cancelled' ? ' · cancelled' : ''}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {birthdays.length > 0 && <span className="chip bg-accent-100 text-ink">🎂 {birthdays.length} birthday{birthdays.length > 1 ? 's' : ''}</span>}
              {newcomers.length > 0 && <span className="chip bg-brand-50 text-brand-700">{newcomers.length} new</span>}
            </div>
          </div>

          {r.status === 'scheduled' && started && new Date(r.ends_at) > new Date() && (
            <button className="btn-accent w-full text-lg" onClick={() => setQr(true)}>📲 Show check-in QR</button>
          )}
          {isAdmin && r.status === 'scheduled' && new Date(r.ends_at) > new Date() && (
            <div className="flex gap-2">
              <button className="btn-outline btn-sm flex-1" onClick={() => setEditing(true)}>Edit class</button>
              <button className="btn-ghost btn-sm flex-1 text-danger" onClick={() => setCancelling(true)}>Cancel class</button>
            </div>
          )}

          {birthdays.length > 0 && (
            <Notice tone="warn">
              🎂 It’s {birthdays.map((b) => `${b.full_name.split(' ')[0]}’s${b.turning ? ` ${ordinal(b.turning)}` : ''}`).join(' and ')} birthday today!
            </Notice>
          )}
          {!started && <p className="text-xs text-muted">Attendance can be marked from 1 hour before class.</p>}

          {r.bookings.length === 0 && wellhub.length === 0 && <p className="py-4 text-sm text-muted">Nobody booked yet.</p>}
          {started && r.bookings.length > 0 && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-success/10 p-2"><p className="text-2xl font-black text-success">{here.length}</p><p className="text-xs font-semibold">Checked in</p></div>
              <div className="rounded-2xl bg-accent-100 p-2"><p className="text-2xl font-black">{waiting.length}</p><p className="text-xs font-semibold">Not checked in</p></div>
              <div className="rounded-2xl bg-canvas p-2"><p className="text-2xl font-black text-muted">{noShows.length}</p><p className="text-xs font-semibold">No-show</p></div>
            </div>
          )}
          {(started ? [
            { key: 'waiting', title: `Not checked in yet (${waiting.length})`, list: waiting },
            { key: 'here', title: `Checked in (${here.length})`, list: here },
            { key: 'noshow', title: `No-show (${noShows.length})`, list: noShows },
          ] : [{ key: 'all', title: '', list: r.bookings }]).filter((g) => g.list.length > 0).map((g) => (
            <section key={g.key}>
              {g.title && <h3 className={`mb-1 text-sm font-black uppercase tracking-wide ${g.key === 'here' ? 'text-success' : g.key === 'waiting' ? 'text-ink' : 'text-muted'}`}>{g.key === 'here' ? '✅ ' : g.key === 'waiting' ? '⏳ ' : ''}{g.title}</h3>}
              <ul className="space-y-2">
                {g.list.flatMap((b) => {
                  const isHere = b.status === 'attended';
                  const friends = b.guests ?? (b.guest_name ? b.guest_name.split(', ').map((name) => ({ name, credit: false })) : []);
                  return [
                    <li key={b.booking_id} className={`flex flex-wrap items-center gap-3 rounded-2xl p-3 ${isHere ? 'border-2 border-success bg-success/10' : b.status === 'no_show' ? 'bg-canvas opacity-70' : 'border border-line'}`}>
                      <button className="relative shrink-0 rounded-full" onClick={() => setOpenId(b.booking_id)} aria-label={`Open ${b.full_name}’s profile`}>
                        <Avatar path={b.avatar_path} name={b.full_name} size={52} />
                        {isHere && <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-success text-sm font-black text-white ring-2 ring-white">✓</span>}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold"><button className="text-left underline decoration-line underline-offset-4 hover:decoration-brand-400" onClick={() => setOpenId(b.booking_id)}>{b.full_name}</button>{b.guest_name && <span className="chip ml-2 bg-accent-100 align-middle text-xs text-ink">+{b.guest_count ?? 1} {(b.guest_count ?? 1) > 1 ? 'friends' : 'friend'}: {b.guest_name}</span>}</p>
                        {isHere && <p className="text-sm font-bold text-success">Checked in{b.checked_in_at ? ` at ${fmt.time(b.checked_in_at)}` : ''} · {b.self_checked_in ? 'scanned the QR' : 'marked by staff'}</p>}
                        {(b.phone || b.email) && !isHere && (
                          <p className="flex flex-wrap gap-x-3 text-xs">
                            {b.phone && <a className="font-semibold text-brand-700" href={`tel:${b.phone.replace(/\s/g, '')}`}>📞 {b.phone}</a>}
                            {b.email && <a className="truncate text-brand-700" href={`mailto:${b.email}`}>{b.email}</a>}
                          </p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <TeenBadge b={b} />
                          {b.is_new && <span className="chip bg-brand-600 text-white">New · first class</span>}
                          {b.is_birthday && <span className="chip bg-accent-500 text-ink">🎂 Birthday{b.turning ? ` · ${b.turning}` : ''}</span>}
                          <span className="text-muted">{b.kind === 'membership' && b.plan_name ? b.plan_name : KIND_LABEL[b.kind]}{started ? '' : ` · ${STATUS_LABEL[b.status] ?? b.status}`}</span>
                        </div>
                        <TeenRosterInfo b={b} />
                        {!b.avatar_path && b.kind !== 'staff' && !b.teen && (
                          <div className="mt-1.5"><MemberPhotoButton memberId={b.user_id} name={b.full_name} hasPhoto={false} onSaved={() => void roster.reload()} className="btn-accent btn-sm" /></div>
                        )}
                      </div>
                      {b.status !== 'pending_payment' && (
                        <div className="flex gap-1">
                          {started && !isHere && <button className="btn-sm btn bg-success text-white" onClick={() => void mark(b, 'attended')}>Check in</button>}
                          {started && b.status === 'booked' && <button className="btn-sm btn-ghost" onClick={() => void mark(b, 'no_show')}>No-show</button>}
                          {started && isHere && <button className="btn-sm btn-ghost text-muted" onClick={() => void mark(b, 'no_show')}>Not here</button>}
                          {isAdmin && b.status === 'booked' && <button className="btn-sm btn-ghost text-danger" onClick={() => void cancel(b)}>Cancel</button>}
                        </div>
                      )}
                    </li>,
                    ...friends.map((f, j) => (
                      <li key={`${b.booking_id}-f${j}`} className="flex items-center gap-3 py-1 pl-6">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-500 font-black text-ink">+1</span>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{f.name}</p>
                          <p className="text-xs text-muted">Friend of {b.full_name} · {f.credit ? `a class from ${b.full_name.split(' ')[0]}’s pack` : 'free friend offer'}{isHere ? ' · arrived with them ✅' : ''}</p>
                        </div>
                      </li>
                    )),
                  ];
                })}
              </ul>
            </section>
          ))}

          {wellhub.length > 0 && <WellhubGuests list={wellhub} canMark={started} isAdmin={isAdmin} onChanged={() => { void roster.reload(); onChanged?.(); }} />}

          {r.status === 'scheduled' && Date.now() - new Date(r.ends_at).getTime() < (isAdmin ? 14 * 86_400_000 : 20 * 60_000) && (
            <AddMember sessionId={sessionId} onAdded={() => { void roster.reload(); onChanged?.(); }} />
          )}
        </div>
      )}
      {qr && r && <CheckInScreen sessionId={sessionId} title={r.title} onClose={() => { setQr(false); void roster.reload(); onChanged?.(); }} />}
      {editing && <EditSessionSheet sessionId={sessionId} onClose={() => setEditing(false)}
        onDone={(n) => { toast(n ? `Class updated. ${n} member(s) notified.` : 'Class updated.'); void roster.reload(); onChanged?.(); }} />}
      {cancelling && r && <CancelSessionSheet session={{ id: sessionId, title: r.title, starts_at: r.starts_at, booked_count: r.booked_count }} onClose={() => setCancelling(false)}
        onDone={(n) => { toast(`Class cancelled. ${n} member(s) notified and given their class back.`); void roster.reload(); onChanged?.(); }} />}
    </Sheet>
  );
}

/** "(12 + 2 friends + 3 Wellhub)" after "17 of 30 booked", when it isn't all members. */
export function bookedBreakdown(booked: number, friends: number, wellhub: number): string {
  if (friends === 0 && wellhub === 0) return '';
  const members = booked - friends - wellhub;
  return ` (${[
    String(members),
    friends > 0 ? `${friends} friend${friends === 1 ? '' : 's'}` : '',
    wellhub > 0 ? `${wellhub} Wellhub` : '',
  ].filter(Boolean).join(' + ')})`;
}

/**
 * Wellhub users booked through the Wellhub app, plus walk-ins who checked in without booking while there
 * was room. Normally they check in with the Wellhub app at the studio, which marks them here by itself.
 * If their phone fails, their teacher can check them in by hand; Wellhub still only pays once the visit
 * is confirmed, which needs their check-in on the Wellhub app. Admins can cancel a Wellhub booking.
 */
function WellhubGuests({ list, canMark, isAdmin, onChanged }: { list: WellhubRosterEntry[]; canMark: boolean; isAdmin: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const here = list.filter((w) => w.status === 'attended').length;
  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try { await fn(); onChanged(); } catch (e) { toast(messageFor((e as { code?: string }).code ?? (e as Error).message, (e as Error).message), 'error'); } finally { setBusy(null); }
  };
  const checkIn = (w: WellhubRosterEntry) => run(w.id, async () => {
    const r = await wellhubStaff.checkIn(w.id);
    toast(r.confirmed ? `${w.full_name} checked in · confirmed by Wellhub` : `${w.full_name} checked in. Wellhub hasn’t confirmed the visit: ask them to check in on the Wellhub app too, or Wellhub won’t pay for it.`, r.confirmed ? undefined : 'error');
  });
  const undo = (w: WellhubRosterEntry) => run(w.id, () => wellhubStaff.undoCheckIn(w.id));
  const cancel = (w: WellhubRosterEntry) => {
    const reason = window.prompt(`Cancel ${w.full_name}’s Wellhub booking? Wellhub will tell them. Reason (recorded):`);
    if (!reason?.trim()) return;
    void run(w.id, async () => { await wellhubStaff.cancel(w.id, reason.trim()); toast('Wellhub booking cancelled.'); });
  };
  return (
    <section>
      <h3 className="mb-1 text-sm font-black uppercase tracking-wide text-ink">Wellhub ({list.length}){here > 0 ? ` · ${here} checked in` : ''}</h3>
      <details className="mb-2 text-xs text-muted">
        <summary className="cursor-pointer font-semibold text-ink-soft">How Wellhub guests check in</summary>
        <ul className="mt-1 list-disc space-y-1 pl-4">
          <li>Wellhub guests check themselves in on the Wellhub app when they arrive. They then turn green here on their own, with “Visit confirmed by Wellhub”.</li>
          <li>Someone with no booking can check in on the app if the class has space. They appear here as a walk-in.</li>
          <li>If a guest is here but not green, ask them to check in on the Wellhub app. Wellhub only pays Drop for visits checked in on the app.</li>
          <li>Use <strong>Check in</strong> only if their app isn’t working. It marks them as here, but the visit stays “not confirmed” until they check in on the app.</li>
          <li>
            If a guest has checked in on the app but doesn’t turn green within a few minutes, message the studio owner straight away with their name and the class.
            Wellhub must confirm the visit within 20 minutes of their app check-in, and the owner can do it by hand in the Wellhub Partners Portal.
          </li>
          <li>Wellhub guests can take one Drop class a day. A second booking or walk-in on the same day is turned down, so they won’t appear here for it.</li>
          <li>Wellhub guests have no profile photo here, so ask their name.</li>
        </ul>
      </details>
      <ul className="space-y-2">
        {list.map((w) => {
          const isHere = w.status === 'attended';
          return (
            <li key={w.id} className={`flex flex-wrap items-center gap-3 rounded-2xl p-3 ${isHere ? 'border-2 border-success bg-success/10' : 'border border-line'}`}>
              <Avatar path={null} name={w.full_name} size={44} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{w.full_name} <span className="chip ml-1 bg-canvas align-middle text-xs text-ink">Wellhub{w.environment === 'sandbox' ? ' · TEST' : ''}</span></p>
                <p className="text-xs text-muted">
                  {isHere
                    ? <span className="font-bold text-success">Checked in{w.checked_in_at ? ` at ${fmt.time(w.checked_in_at)}` : ''} · {w.manual ? 'by staff' : 'on the Wellhub app'}{w.walk_in ? ' · walk-in, no booking' : ''}</span>
                    : 'Booked on Wellhub · checks in with the Wellhub app'}
                </p>
                {isHere && (w.confirmed
                  ? <p className="text-xs font-semibold text-success">✓ Visit confirmed by Wellhub</p>
                  : <p className="text-xs font-semibold text-danger">Not confirmed by Wellhub yet{w.manual ? ': they need to check in on the Wellhub app as well' : ''}</p>)}
              </div>
              <div className="flex gap-1">
                {canMark && !isHere && <button className="btn-sm btn bg-success text-white" disabled={busy === w.id} onClick={() => void checkIn(w)}>Check in</button>}
                {isHere && w.manual && !w.confirmed && <button className="btn-sm btn-ghost text-muted" disabled={busy === w.id} onClick={() => void undo(w)}>Not here</button>}
                {isAdmin && !isHere && <button className="btn-sm btn-ghost text-danger" disabled={busy === w.id} onClick={() => cancel(w)}>Cancel</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Search a member and book them into this class with their membership. */
function AddMember({ sessionId, onAdded }: { sessionId: string; onAdded: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<MemberMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return; }
    let live = true;
    setSearching(true);
    const t = setTimeout(() => {
      api.findMembers(term)
        .then((r) => live && setResults(r))
        .catch(() => live && setResults([]))
        .finally(() => live && setSearching(false));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  async function add(m: MemberMatch) {
    setBusyId(m.id);
    setError(null);
    try {
      const res = await api.staffBook(sessionId, m.id);
      toast(`${m.full_name} booked in · ${isUnlimited(res.classes_remaining) ? 'unlimited plan' : `${res.classes_remaining} ${res.classes_remaining === 1 ? 'class' : 'classes'} left`}.`);
      setQ('');
      onAdded();
    } catch (e) {
      setError(e instanceof AppError ? `${m.full_name}: ${e.message}` : (e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-line p-4">
      <h3 className="font-bold">Book a member</h3>
      <p className="text-xs text-muted">For someone who forgot to book. Uses one class from their membership, as if they booked themselves. Check them in on the list once they’re here.</p>
      <input className="input mt-3" placeholder="Search by name, email or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <div className="mt-3"><ErrorNotice error={error} /></div>}
      <ul className="mt-2 divide-y divide-line">
        {searching && <li className="py-3 text-center text-brand-600"><Spinner /></li>}
        {!searching && q.trim().length >= 2 && results.length === 0 && <li className="py-3 text-sm text-muted">No members found.</li>}
        {results.map((m) => (
          <li key={m.id} className="flex items-center gap-3 py-2.5">
            <Avatar path={m.avatar_path} name={m.full_name} size={36} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{m.full_name || '—'}</p>
              <p className="truncate text-xs text-muted">{[m.email, m.phone].filter(Boolean).join(' · ')}</p>
            </div>
            <button className="btn-sm btn-primary" disabled={busyId !== null} onClick={() => void add(m)}>
              {busyId === m.id && <Spinner />}Add
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Full-screen QR for members to scan (new code every 30 seconds), with arrivals as they check in. */
function CheckInScreen({ sessionId, title, onClose }: { sessionId: string; title: string; onClose: () => void }) {
  useBackToClose(onClose);
  const [img, setImg] = useState<string | null>(null);
  const [left, setLeft] = useState(30);
  const [alerts, setAlerts] = useState<CheckInAlert[]>([]);
  const [alarm, setAlarm] = useState<CheckInAlert | null>(null);
  const [arrived, setArrived] = useState<RosterEntry[]>([]);
  const [waiting, setWaiting] = useState<RosterEntry[]>([]);
  const toast = useToast();
  const [shout, setShout] = useState<RosterEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true; let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const c = await checkin.code(sessionId);
        if (!live) return;
        setImg(await QRCode.toDataURL(checkin.url(sessionId, c.code), { width: 720, margin: 1, errorCorrectionLevel: 'M' }));
        setLeft(c.valid_for); setError(null);
        timer = setTimeout(refresh, Math.max(2, c.valid_for) * 1000);
      } catch (e) { if (live) { setError((e as Error).message); timer = setTimeout(refresh, 5000); } }
    };
    void refresh();
    // Keep the screen awake while the code is showing, and get a fresh code the moment it comes back on
    // (a dimmed or locked phone otherwise keeps showing an old code that no longer scans).
    let lock: { release: () => Promise<void> } | null = null;
    const wake = async () => {
      try { lock = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* not supported or denied */ }
    };
    void wake();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer); setImg(null); void refresh(); void wake();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      live = false; clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [sessionId]);
  useEffect(() => { const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000); return () => clearInterval(t); }, []);
  // Scans that didn't go through: shown in red until that person is checked in.
  useEffect(() => {
    let seen: Set<number> | null = null;
    const poll = async () => {
      try {
        const list = await checkin.alerts(sessionId);
        if (seen) { const fresh = list.find((a) => !seen!.has(a.id)); if (fresh) { setAlarm(fresh); setTimeout(() => setAlarm((x) => (x === fresh ? null : x)), 8000); } }
        seen = new Set(list.map((a) => a.id));
        setAlerts(list);
      } catch { /* keep showing the code */ }
    };
    void poll();
    const t = setInterval(() => void poll(), 4000);
    return () => clearInterval(t);
  }, []);
  // Who has checked in (polled every 4 seconds); the newest arrival gets a moment on screen.
  useEffect(() => {
    let seen: Set<string> | null = null;
    const poll = async () => {
      try {
        const r = await api.roster(sessionId);
        const here = r.bookings.filter((b) => b.status === 'attended');
        if (seen) { const fresh = here.find((b) => !seen!.has(b.booking_id)); if (fresh) { setShout(fresh); setTimeout(() => setShout((x) => (x === fresh ? null : x)), 6000); } }
        seen = new Set(here.map((b) => b.booking_id));
        setArrived(here);
        setWaiting(r.bookings.filter((b) => b.status === 'booked'));
      } catch { /* keep showing the code */ }
    };
    void poll();
    const t = setInterval(() => void poll(), 4000);
    return () => clearInterval(t);
  }, [sessionId]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center overflow-y-auto bg-ink p-4 text-white">
      {shout?.is_birthday && <Celebration emojis={['🎂', '🎉', '🎈']} count={40} />}
      <div className="flex w-full max-w-md items-center justify-between">
        <button className="flex items-center gap-1 rounded-full bg-white/15 px-4 py-2 font-semibold text-white hover:bg-white/25" onClick={onClose}>← Back</button>
        <p className="font-bold text-right">{title} · check-in</p>
      </div>
      <div className="mt-4 w-full max-w-md rounded-3xl bg-white p-4">
        {img ? <img src={img} alt="Check-in QR code" className="w-full" /> : <div className="aspect-square w-full animate-pulse rounded-2xl bg-canvas" />}
      </div>
      <p className="mt-3 text-center text-white/80">Members: open the Drop app and tap <strong>📷 Check in</strong> (or scan with your phone camera).<br /><span className="text-xs">New code in {left}s{error ? ' · reconnecting…' : ''}</span></p>
      {shout && (
        <div className={`mt-4 w-full max-w-md rounded-2xl p-4 text-center ${shout.is_birthday ? 'bg-accent-500 text-ink' : shout.is_new ? 'bg-brand-600' : 'bg-success'}`}>
          <p className="text-2xl font-black">{shout.is_birthday ? '🎂 ' : shout.is_new ? '✨ ' : '✅ '}{shout.full_name}</p>
          <p className="font-semibold">{shout.is_birthday ? `It’s their birthday${shout.turning ? ` (${shout.turning})` : ''}! Sing it! 🎉` : shout.is_new ? 'FIRST CLASS: say hi and make them welcome!' : 'Checked in'}</p>
          {(shout.guests?.length ?? 0) > 0 && <p className="mt-2 rounded-xl bg-white/20 px-3 py-2 text-xl font-black">+{shout.guests!.length} {shout.guests!.length === 1 ? 'friend' : 'friends'}: {shout.guests!.map((g) => g.name).join(', ')}</p>}
        </div>
      )}
      {alarm && (
        <div className="mt-4 w-full max-w-md rounded-2xl bg-danger p-4 text-center">
          <p className="text-2xl font-black">⚠️ {alarm.full_name}</p>
          <p className="font-semibold">{ALERT_REASON[alarm.reason] ?? 'couldn’t check in'}{alarm.reason === 'checkin_not_booked' ? '. Their phone offers to book now.' : ''}</p>
        </div>
      )}
      {alerts.length > 0 && (
        <div className="mt-4 w-full max-w-md rounded-2xl border-2 border-danger/70 bg-danger/15 p-3">
          <p className="text-sm font-bold">⚠️ Scanned but not checked in ({alerts.length})</p>
          <ul className="mt-1 space-y-1 text-sm">
            {alerts.map((a) => <li key={a.id}><strong>{a.full_name}</strong> {ALERT_REASON[a.reason] ?? 'couldn’t check in'}{a.title ? ` (${a.title})` : ''}</li>)}
          </ul>
        </div>
      )}
      <div className="mt-4 grid w-full max-w-md grid-cols-2 gap-2 text-center">
        <div className="rounded-2xl bg-success/25 p-2"><p className="text-3xl font-black">{arrived.length}</p><p className="text-xs font-semibold">✅ Checked in</p></div>
        <div className="rounded-2xl bg-accent-500/25 p-2"><p className="text-3xl font-black">{waiting.length}</p><p className="text-xs font-semibold">⏳ Not checked in yet</p></div>
      </div>
      {waiting.length > 0 && (
        <div className="mt-3 w-full max-w-md rounded-2xl border-2 border-accent-500/60 p-3">
          <p className="text-sm font-bold">⏳ Not checked in yet ({waiting.length})</p>
          <p className="text-xs text-white/60">Tap a name to check them in by hand.</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {waiting.map((b) => (
              <li key={b.booking_id}>
                <button className="chip border border-accent-500/70 bg-transparent text-white" onClick={async () => {
                  if (!confirm(`Check in ${b.full_name}?`)) return;
                  try { await api.setAttendance(b.booking_id, 'attended'); setWaiting((w) => w.filter((x) => x.booking_id !== b.booking_id)); setArrived((a) => [...a, { ...b, status: 'attended' }]); }
                  catch (e) { toast((e as Error).message, 'error'); }
                }}>{b.full_name}{b.guests?.length ? ` +${b.guests.length}` : ''}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 w-full max-w-md rounded-2xl border-2 border-success/70 bg-success/15 p-3">
        <p className="text-sm font-bold">✅ Checked in ({arrived.length})</p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {arrived.length === 0 && <li className="text-xs text-white/60">Nobody yet.</li>}
          {arrived.map((b) => <li key={b.booking_id} className="chip bg-success text-white">✓ {b.is_birthday ? '🎂 ' : b.is_new ? '✨ ' : ''}{b.full_name}{b.guests?.length ? ` +${b.guests.length}` : ''}</li>)}
        </ul>
      </div>
      <button className="btn mt-6 w-full max-w-md border-2 border-white/30 text-white hover:bg-white/10" onClick={onClose}>← Back to class list</button>
    </div>
  );
}
