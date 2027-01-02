import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAsync } from '../lib/useAsync';
import { formatKey, localDateKey } from '../domain/time';
import { isExpiringSoon, lastValidDay } from '../domain/membership';
import { isUnlimited } from '../domain/plans';
import { isLive, outOfClasses } from '../domain/subscription';
import { OutOfClassesCard } from './OutOfClasses';
import type { Membership } from '../api/types';

const EXPIRING_DAYS = 7;

const classesLeft = (m: Membership) =>
  isUnlimited(m.classes_total) ? 'Unlimited classes' : `${m.classes_remaining} ${m.classes_remaining === 1 ? 'class' : 'classes'} left`;

/**
 * The member's membership at a glance on Home: active, on pause, about to
 * expire, or time to renew (with pay next month now / upgrade for monthly
 * members). Nothing for people who never had a membership.
 */
export function MembershipStatusCard({ userId }: { userId: string }) {
  const d = useAsync(async () => {
    const [ms, subs] = await Promise.all([api.myMemberships(userId), api.mySubscriptions(userId)]);
    return { ms: ms.filter((m) => !m.is_test && m.admin_status === 'valid'), subs };
  }, [userId]);
  if (!d.data || d.data.ms.length === 0) return null;
  const { ms, subs } = d.data;
  const sub = subs.find(isLive) ?? null;

  const paused = ms.find((m) => m.state === 'paused' && m.classes_remaining > 0);
  const active = ms.filter((m) => ['active', 'pending_activation'].includes(m.state) && m.classes_remaining > 0)
    .sort((a, b) => (a.expires_at ?? '9').localeCompare(b.expires_at ?? '9'))[0];

  if (paused) {
    const today = localDateKey(new Date());
    const pause = paused.pauses.filter((p) => !p.is_cancelled && p.ends_on >= today).sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0];
    return (
      <Card tone="pause" label="On pause" title={pause ? `Back on ${formatKey(nextDay(pause.ends_on), { weekday: 'long', day: 'numeric', month: 'long' })}` : 'Your membership is on pause'}>
        {paused.plan_name} · {classesLeft(paused)}
        {paused.expires_at && <> · now valid until {formatKey(lastValidDay(paused.expires_at), { day: 'numeric', month: 'long' })}</>}.
        {' '}Paused days are added to the end, so you don’t lose any.
        <Actions><Link to="/account" className="btn bg-white text-ink hover:bg-white/90">My membership</Link></Actions>
      </Card>
    );
  }

  if (active) {
    const expiring = !sub && isExpiringSoon(active.expires_at, EXPIRING_DAYS);
    const until = active.expires_at ? formatKey(lastValidDay(active.expires_at), { weekday: 'long', day: 'numeric', month: 'long' }) : null;
    if (expiring) {
      return (
        <Card tone="warn" label="About to expire" title={`${classesLeft(active)}: use ${active.classes_remaining === 1 ? 'it' : 'them'} by ${until}`}>
          Your {active.plan_name} ends soon. Book your last {active.classes_remaining === 1 ? 'class' : 'classes'}, and renew to keep dancing.
          <Actions>
            <Link to="/timetable" className="btn bg-white text-ink hover:bg-white/90">Book a class</Link>
            <Link to="/memberships" className="btn border-2 border-white/70 text-white hover:bg-white/10">Renew</Link>
          </Actions>
        </Card>
      );
    }
    return (
      <Card tone="ok" label="Active" title={classesLeft(active)}>
        {active.plan_name}
        {sub?.next_billing_on
          ? <> · next {isUnlimited(sub.plan_snapshot.class_count) ? 'month' : `${sub.plan_snapshot.class_count} classes`} on {formatKey(sub.next_billing_on, { day: 'numeric', month: 'long' })}</>
          : until && <> · valid until {until}</>}.
        <Actions><Link to="/timetable" className="btn bg-white text-ink hover:bg-white/90">Book a class</Link></Actions>
      </Card>
    );
  }

  // No classes left (used up or expired): renew, or for monthly members pay next month now / upgrade.
  const out = outOfClasses(ms, subs);
  if (!out) return null;
  const last = ms[0];
  // Long gone? Don't nag people whose membership ended more than 60 days ago.
  if (out.kind === 'renew' && last.expires_at && Date.now() - new Date(last.expires_at).getTime() > 60 * 86_400_000) return null;
  return <div className="container-page pt-6"><OutOfClassesCard out={out} /></div>;
}

function nextDay(key: string) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const TONES = {
  ok: 'from-brand-700 to-brand-500',
  pause: 'from-ink to-brand-700',
  warn: 'from-accent-500 to-brand-600',
};

function Card({ tone, label, title, children }: { tone: keyof typeof TONES; label: string; title: string; children: React.ReactNode }) {
  return (
    <section className="container-page pt-6" aria-label="My membership">
      <div className={`rounded-3xl bg-gradient-to-br p-5 text-white shadow-lg ${TONES[tone]}`}>
        <p className="text-xs font-extrabold uppercase tracking-widest text-white/80">{label}</p>
        <p className="mt-1 text-2xl font-black leading-tight">{title}</p>
        <div className="mt-2 text-white/90">{children}</div>
      </div>
    </section>
  );
}

const Actions = ({ children }: { children: React.ReactNode }) => <div className="mt-4 flex flex-wrap gap-2">{children}</div>;

