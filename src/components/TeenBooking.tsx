import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../lib/useAsync';
import { teens, type TeenOption } from '../lib/teens';
import { messageFor } from '../domain/messages';
import { isUnlimited } from '../domain/plans';
import { fmt } from '../domain/time';
import { Notice, Spinner, useToast } from './ui';

const passLabel = (p: TeenOption['passes'][number], first: string) =>
  `${p.owner === 'teen' ? `${first}’s` : 'Your'} ${p.plan_name} · ${isUnlimited(p.classes_remaining) ? 'unlimited' : `${p.classes_remaining} left`}${p.expires_at ? `, until ${fmt.date(p.expires_at)}` : ''}`;

/** In a class's booking sheet: book the parent's teens into it. Shown only to parents with teens. */
export function TeenBooking({ sessionId, onChanged }: { sessionId: string; onChanged: () => void }) {
  const opts = useAsync(() => teens.options(sessionId), [sessionId]);
  if (!opts.data?.length) return null;
  return (
    <div className="rounded-2xl border-2 border-brand-200 p-4">
      <p className="font-bold">Book your teens</p>
      <div className="mt-2 space-y-3">
        {opts.data.map((t) => <TeenRow key={t.teen_id} t={t} sessionId={sessionId} onDone={() => { void opts.reload(); onChanged(); }} />)}
      </div>
    </div>
  );
}

function TeenRow({ t, sessionId, onDone }: { t: TeenOption; sessionId: string; onDone: () => void }) {
  const toast = useToast();
  const first = t.full_name.split(' ')[0];
  const [pass, setPass] = useState(t.passes[0]?.membership_id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function book() {
    setBusy(true); setError(null);
    try {
      const r = await teens.book(sessionId, t.teen_id, pass || null);
      toast(`${first} is booked in${r.pass_owner === 'parent' ? ' with your pass' : ''}.`);
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  if (t.booking_id) return <p className="text-sm">✅ <strong>{first}</strong> is booked in. Cancel from <Link to="/account" className="font-semibold text-brand-700">your account</Link>.</p>;
  if (t.issue && t.issue !== 'already_booked') return <p className="text-sm text-muted"><strong className="text-ink">{first}</strong>: {messageFor(t.issue)}</p>;
  if (!t.passes.length) {
    return (
      <div className="text-sm">
        <p><strong>{first}</strong>: no pass of {first}’s or yours covers this class.</p>
        <Link to="/memberships" className="font-semibold text-brand-700">Buy a pass →</Link>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {t.passes.length > 1 && (
        <label className="block text-sm">
          <span className="sr-only">Pass for {first}</span>
          <select className="input" value={pass} onChange={(e) => setPass(e.target.value)}>
            {t.passes.map((p) => <option key={p.membership_id} value={p.membership_id}>{passLabel(p, first)}</option>)}
          </select>
        </label>
      )}
      <button className="btn-primary w-full" disabled={busy} onClick={() => void book()}>
        {busy && <Spinner />}Book {first} (age {t.age})
      </button>
      {t.passes.length === 1 && <p className="text-xs text-muted">Uses {passLabel(t.passes[0], first).replace(/^Your/, 'your')}.</p>}
      {error && <Notice tone="warn">{error}</Notice>}
    </div>
  );
}
