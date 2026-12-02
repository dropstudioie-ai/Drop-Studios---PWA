import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAsync } from '../lib/useAsync';
import { formatPrice } from '../domain/money';
import { fmt } from '../domain/time';

/**
 * For people who've only come as a Drop In: the Intro Offer (they're still eligible) and the next class
 * in the style they tried, one tap each. Nothing shows for anyone who has had a membership.
 */
export function ComeBackOffer({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const d = useAsync(async () => {
    const [first, bookings, plans] = await Promise.all([api.isFirstTimeCustomer(), api.myBookings(userId), api.plans()]);
    const intro = plans.find((p) => p.first_time_only);
    const tried = bookings.filter((b) => b.payment?.kind === 'drop_in' && ['booked', 'attended'].includes(b.status) && b.session)
      .sort((a, b) => (b.session!.starts_at).localeCompare(a.session!.starts_at))[0];
    if (!first || !intro || !tried?.session) return null;
    const style = tried.session.style;
    const soon = await api.sessions(new Date().toISOString(), new Date(Date.now() + 15 * 864e5).toISOString());
    const next = soon.find((s) => s.status === 'scheduled' && s.style_id === tried.session!.style_id && new Date(s.starts_at) > new Date() && s.availability !== 'full'
      && !bookings.some((b) => b.session_id === s.id && b.status === 'booked'));
    const dropIn = tried.payment?.amount_cents ?? null;
    return { intro, style, next, dropIn };
  }, [userId]);
  const x = d.data;
  if (!x) return null;
  const each = x.intro.price_cents / x.intro.class_count;
  return (
    <section className={compact ? 'mt-6 text-left' : 'container-page pt-6'} aria-labelledby="comeback-h">
      <div className="rounded-3xl bg-gradient-to-br from-accent-500 to-brand-600 p-5 text-white shadow-lg">
        <h2 id="comeback-h" className="text-2xl font-black">Loved {x.style?.name ?? 'your class'}? 🎉</h2>
        <p className="mt-1 text-white/90">
          Get <strong>{x.intro.class_count} classes for {formatPrice(x.intro.price_cents, x.intro.currency)}</strong> with our Intro Offer: that’s {formatPrice(Math.round(each), x.intro.currency)} a class{x.dropIn ? ` instead of ${formatPrice(x.dropIn)}` : ''}. Any style, for new members only.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Link to={`/checkout/${x.intro.code}`} className="btn bg-white text-lg font-black text-ink hover:bg-white/90">Get the Intro Offer</Link>
          {x.next && <Link to={`/timetable?class=${x.next.id}`} className="btn border-2 border-white/60 text-white hover:bg-white/10">Next {x.style?.name ?? 'class'}: {fmt.weekdayShort(x.next.starts_at)} {fmt.dayMonth(x.next.starts_at)}, {fmt.time(x.next.starts_at)} →</Link>}
        </div>
      </div>
    </section>
  );
}
