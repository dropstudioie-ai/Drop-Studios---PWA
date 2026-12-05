import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../lib/useAsync';
import { fetchYearReview, REVIEW_YEAR, reviewOpen } from '../lib/yearReview';

/** "Your Drop 2026 is here": shown from 20 December to members who danced this year (admins see it early to preview). */
export function YearReviewBanner() {
  const { session, isAdmin } = useAuth();
  const open = reviewOpen() || isAdmin;
  const data = useAsync(async () => (session && open ? fetchYearReview() : null), [session?.user.id, open]);
  if (!open || !data.data || data.data.classes === 0) return null;
  const r = data.data;
  return (
    <div className="container-page pt-6">
      <Link to={`/${REVIEW_YEAR}`} className="relative block overflow-hidden rounded-3xl bg-ink p-5 text-white shadow-xl">
        <span className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-brand-600 opacity-70 blur-2xl" />
        <span className="pointer-events-none absolute -bottom-12 -left-6 h-36 w-36 rounded-full bg-accent-500 opacity-50 blur-2xl" />
        <span className="relative block text-xs font-extrabold uppercase tracking-widest text-accent-400">🎁 Your Drop {REVIEW_YEAR}</span>
        <span className="relative mt-1 block text-2xl font-black leading-tight">{r.classes} {r.classes === 1 ? 'class' : 'classes'}, {r.styles.length} {r.styles.length === 1 ? 'style' : 'styles'}{r.instructor ? `, and a favourite instructor…` : ''}</span>
        <span className="relative mt-3 inline-block rounded-full bg-accent-500 px-4 py-1.5 font-bold text-ink">See your year & share it →</span>
      </Link>
    </div>
  );
}
