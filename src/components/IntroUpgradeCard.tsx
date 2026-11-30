import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAsync } from '../lib/useAsync';
import { formatPrice } from '../domain/money';

const NEXT = ['single-4', 'multi-5', 'multi-8'];

/** Home: once the Intro Offer is used up (and nothing else is active), one tap to a monthly plan. */
export function IntroUpgradeCard({ userId }: { userId: string }) {
  const d = useAsync(async () => {
    const [ms, plans] = await Promise.all([api.myMemberships(userId), api.plans()]);
    const intro = ms.find((m) => /intro/i.test(m.plan_name) && m.admin_status === 'valid' && m.classes_remaining === 0);
    const other = ms.some((m) => m !== intro && m.admin_status === 'valid' && m.classes_remaining > 0 && (!m.expires_at || new Date(m.expires_at) > new Date()));
    return intro && !other ? plans.filter((p) => NEXT.includes(p.code)).sort((a, b) => a.price_cents - b.price_cents) : [];
  }, [userId]);
  const plans = d.data ?? [];
  if (!plans.length) return null;
  return (
    <section className="container-page pt-6" aria-labelledby="intro-up-h">
      <div className="rounded-3xl bg-gradient-to-br from-brand-600 to-accent-500 p-5 text-white shadow-lg">
        <p className="text-3xl">🎉</p>
        <h2 id="intro-up-h" className="mt-1 text-2xl font-black">You’ve finished your intro classes!</h2>
        <p className="mt-1 text-white/90">Keep the rhythm going. Pick a monthly plan: one tap and you’re in. You can pause it when you travel.</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {plans.map((p) => (
            <Link key={p.code} to={`/checkout/${p.code}`} className={`rounded-2xl p-3 text-ink transition hover:-translate-y-0.5 ${p.highlight === 'recommended' ? 'bg-white ring-4 ring-white/50' : 'bg-white/90'}`}>
              {p.highlight === 'recommended' && <span className="chip bg-accent-500 text-xs text-ink">Most popular</span>}
              <span className="mt-1 block font-black">{p.name}</span>
              <span className="block text-sm text-ink-soft">{p.class_count} classes a month · {p.code === 'single-4' ? 'one style' : 'any style'}</span>
              <span className="mt-1 block font-display text-xl font-black">{formatPrice(p.price_cents, p.currency)}<span className="text-sm font-semibold text-ink-soft">/month</span></span>
            </Link>
          ))}
        </div>
        <Link to="/memberships" className="mt-3 inline-block text-sm font-semibold text-white underline">See all plans</Link>
      </div>
    </section>
  );
}
