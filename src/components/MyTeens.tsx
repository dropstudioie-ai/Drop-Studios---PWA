import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Membership } from '../api/types';
import { useAsync } from '../lib/useAsync';
import { ageOn, teens, TEEN_MAX_AGE, TEEN_MIN_AGE, type Teen, type TeenInput } from '../lib/teens';
import { fmt, localDateKey } from '../domain/time';
import { isUnlimited } from '../domain/plans';
import { ErrorNotice, Field, Notice, Sheet, Spinner, useToast } from './ui';

const EMPTY: TeenInput = { full_name: '', date_of_birth: '', medical_notes: '', emergency_name: '', emergency_phone: '', collected_by: '' };

/** "Your teens": the parent adds their 12–17 year olds, books for them and sees their classes. */
export function MyTeens({ passes, onChanged }: { passes: Membership[]; onChanged: () => void }) {
  const list = useAsync(() => teens.mine(), []);
  const toast = useToast();
  const [editing, setEditing] = useState<Teen | 'new' | null>(null);
  const [giving, setGiving] = useState<Teen | null>(null);
  const [cancelling, setCancelling] = useState<{ teen: Teen; booking: Teen['upcoming'][number] } | null>(null);
  const reload = () => { void list.reload(); onChanged(); };

  async function remove(t: Teen) {
    if (!confirm(`Remove ${t.full_name} from your account?`)) return;
    try { await teens.remove(t.teen_id); toast(`${t.full_name.split(' ')[0]} removed.`); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }

  return (
    <section className="mt-10" aria-labelledby="teens-h">
      <div className="flex items-end justify-between gap-2">
        <h2 id="teens-h" className="text-xl font-black">Your teens</h2>
        {list.data && list.data.length > 0 && <button className="btn-outline btn-sm" onClick={() => setEditing('new')}>+ Add a teen</button>}
      </div>
      {list.error && <div className="mt-3"><ErrorNotice error={list.error} onRetry={list.reload} /></div>}
      {list.data && list.data.length === 0 && (
        <div className="card mt-3 p-5">
          <p className="font-semibold">Book classes for your son or daughter (12–17)</p>
          <p className="mt-1 text-sm text-muted">Add them here and you can book them into classes from your account, using their own pass or one of yours. They don’t need their own login, and their teacher will know they’re under 18.</p>
          <button className="btn-primary mt-3" onClick={() => setEditing('new')}>Add a teen</button>
        </div>
      )}
      <div className="mt-3 space-y-3">
        {list.data?.map((t) => (
          <div key={t.teen_id} className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-lg font-black">{t.full_name}</p>
                <p className="text-sm text-muted">Age {t.age}{t.medical_notes ? ' · medical notes added' : ''}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn-ghost btn-sm" onClick={() => setEditing(t)}>Edit details</button>
                <button className="btn-ghost btn-sm" onClick={() => setGiving(t)}>Give a pass</button>
                <button className="btn-ghost btn-sm text-danger" onClick={() => void remove(t)}>Remove</button>
              </div>
            </div>
            <p className="mt-2 text-sm">
              {t.passes.length === 0
                ? <span className="text-muted">No pass of their own: their classes use one of yours.</span>
                : t.passes.map((p) => `${p.plan_name}: ${isUnlimited(p.classes_remaining) ? 'unlimited' : `${p.classes_remaining} ${p.classes_remaining === 1 ? 'class' : 'classes'} left`}${p.expires_at ? `, until ${fmt.date(p.expires_at)}` : ''}`).join(' · ')}
            </p>
            <div className="mt-3 space-y-2">
              {t.upcoming.length === 0 && <p className="text-sm text-muted">No classes booked. <Link to="/timetable" className="font-semibold text-brand-700">Book a class →</Link></p>}
              {t.upcoming.map((b) => (
                <div key={b.booking_id} className="flex items-center justify-between gap-3 rounded-xl bg-canvas px-3 py-2">
                  <div className="text-sm">
                    <p className="font-semibold">{b.title}</p>
                    <p className="text-muted">{fmt.dateTime(b.starts_at)}{b.instructor ? ` · ${b.instructor}` : ''}{b.pass_owner === 'parent' ? ' · your pass' : ''}</p>
                  </div>
                  {b.is_ticket
                    ? <span className="text-xs text-muted">Contact the studio to change</span>
                    : <button className="btn-sm btn-ghost text-danger" onClick={() => setCancelling({ teen: t, booking: b })}>Cancel</button>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {editing && <TeenSheet teen={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {giving && <GivePassSheet teen={giving} passes={passes} onClose={() => setGiving(null)} onDone={() => { setGiving(null); reload(); }} />}
      {cancelling && <CancelTeenSheet {...cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); reload(); }} />}
    </section>
  );
}

function TeenSheet({ teen, onClose, onSaved }: { teen: Teen | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<TeenInput>(teen ? {
    full_name: teen.full_name, date_of_birth: teen.date_of_birth, medical_notes: teen.medical_notes ?? '',
    emergency_name: teen.emergency_name ?? '', emergency_phone: teen.emergency_phone ?? '', collected_by: teen.collected_by ?? '',
  } : EMPTY);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof TeenInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const today = localDateKey(new Date());
  const age = form.date_of_birth ? ageOn(form.date_of_birth, today) : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (age == null || age < TEEN_MIN_AGE || age > TEEN_MAX_AGE) { setError(`Teens must be between ${TEEN_MIN_AGE} and ${TEEN_MAX_AGE} years old.`); return; }
    if (!teen && !consent) { setError('Please tick the box to confirm.'); return; }
    setBusy(true);
    try {
      if (teen) await teens.update(teen.teen_id, form); else await teens.add(form, consent);
      toast(teen ? 'Details saved.' : `${form.full_name.split(' ')[0]} added. You can now book classes for them.`);
      onSaved();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  return (
    <Sheet open onClose={onClose} title={teen ? `${teen.full_name.split(' ')[0]}’s details` : 'Add a teen'}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Full name"><input className="input" value={form.full_name} onChange={set('full_name')} required autoComplete="off" /></Field>
        <Field label="Date of birth" hint={age != null ? `Age ${age}` : 'Teens aged 12 to 17'}>
          <input className="input" type="date" min="1990-01-01" max={today} value={form.date_of_birth} onChange={set('date_of_birth')} required />
        </Field>
        <Field label="Medical conditions or allergies" hint="Shown to their teacher. Leave empty if none.">
          <textarea className="input min-h-20" value={form.medical_notes} onChange={set('medical_notes')} maxLength={1000} placeholder="e.g. asthma, inhaler in their bag" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Emergency contact" hint="If it isn’t you"><input className="input" value={form.emergency_name} onChange={set('emergency_name')} maxLength={80} /></Field>
          <Field label="Emergency contact’s phone"><input className="input" type="tel" value={form.emergency_phone} onChange={set('emergency_phone')} maxLength={30} /></Field>
        </div>
        <Field label="Who can collect them after class?" hint="Or say if they can leave on their own.">
          <input className="input" value={form.collected_by} onChange={set('collected_by')} maxLength={200} placeholder="e.g. me or their grandmother Ana / can go home alone" />
        </Field>
        {!teen && (
          <label className="flex items-start gap-3 rounded-xl bg-canvas p-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>I’m their parent or legal guardian. I agree to Drop’s <Link to="/terms" className="font-semibold underline" target="_blank">terms</Link> for under-18s, I’ve read Drop’s <Link to="/safeguarding" className="font-semibold underline" target="_blank">Child Safeguarding Statement</Link> and <Link to="/code-of-behaviour" className="font-semibold underline" target="_blank">Code of Behaviour</Link>, the details above are correct, and I’ll keep them up to date.</span>
          </label>
        )}
        <Notice tone="info">Teens don’t get their own login: you book and cancel for them here. Drop never photographs or films under-18s, and never sends them emails or offers. Read how we keep teens safe in our <Link to="/safeguarding" className="font-semibold underline" target="_blank">Child Safeguarding Statement</Link>.</Notice>
        {error && <ErrorNotice error={error} />}
        <div className="flex gap-2">
          <button type="button" className="btn-ghost flex-1" onClick={onClose}>Cancel</button>
          <button className="btn-primary flex-1" disabled={busy}>{busy && <Spinner />}{teen ? 'Save' : 'Add teen'}</button>
        </div>
      </form>
    </Sheet>
  );
}

function GivePassSheet({ teen, passes, onClose, onDone }: { teen: Teen; passes: Membership[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const first = teen.full_name.split(' ')[0];
  const movable = passes.filter((p) => !p.subscription_id && p.classes_remaining > 0 && p.state !== 'paused');
  async function give(p: Membership) {
    setBusy(p.id); setError(null);
    try { await teens.givePass(p.id, teen.teen_id); toast(`${p.plan_name} is now ${first}’s.`); onDone(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <Sheet open onClose={onClose} title={`Give a pass to ${first}`}>
      <p className="text-sm text-ink-soft">A pass you give to {first} is only used for {first}’s classes. You don’t need to do this: you can also book {first}’s classes with your own pass. Only passes you haven’t started using can be given.</p>
      <div className="mt-4 space-y-2">
        {movable.length === 0 && <Notice tone="info">You have no unused passes. <Link to="/memberships" className="font-semibold underline">Buy a pass</Link>, then give it to {first} here.</Notice>}
        {movable.map((p) => (
          <div key={p.id} className="card flex items-center justify-between gap-3 p-3">
            <div className="text-sm">
              <p className="font-semibold">{p.plan_name}</p>
              <p className="text-muted">{isUnlimited(p.classes_remaining) ? 'Unlimited' : `${p.classes_remaining} ${p.classes_remaining === 1 ? 'class' : 'classes'}`}{p.expires_at ? ` · until ${fmt.date(p.expires_at)}` : ''}</p>
            </div>
            <button className="btn-primary btn-sm" disabled={!!busy} onClick={() => void give(p)}>{busy === p.id && <Spinner />}Give to {first}</button>
          </div>
        ))}
      </div>
      {error && <div className="mt-3"><ErrorNotice error={error} /></div>}
    </Sheet>
  );
}

function CancelTeenSheet({ teen, booking, onClose, onDone }: { teen: Teen; booking: Teen['upcoming'][number]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = teen.full_name.split(' ')[0];
  async function go() {
    setBusy(true); setError(null);
    try {
      const r = await teens.cancel(booking.booking_id);
      toast(r.class_restored ? `${first}’s booking cancelled. The class has been returned.` : `${first}’s booking cancelled. This late cancellation used the class.`, r.class_restored ? 'success' : 'info');
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Sheet open onClose={onClose} title={`Cancel ${first}’s class?`}>
      <p className="text-sm">{booking.title} · {fmt.dateTime(booking.starts_at)}</p>
      <p className="mt-2 text-sm text-muted">The usual cancellation rules apply: cancel in time and the class goes back on the pass.</p>
      {error && <div className="mt-3"><ErrorNotice error={error} /></div>}
      <div className="mt-4 flex gap-2">
        <button className="btn-ghost flex-1" onClick={onClose}>Keep booking</button>
        <button className="btn-danger flex-1" disabled={busy} onClick={() => void go()}>{busy && <Spinner />}Yes, cancel</button>
      </div>
    </Sheet>
  );
}
