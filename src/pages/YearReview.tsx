import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../lib/useAsync';
import { fetchYearReview, MONTHS, renderYearReview, reviewOpen, saveBlob, shareYearReview, styleArt, type YearReview } from '../lib/yearReview';
import { ErrorNotice, PageSpinner, Spinner, useToast } from '../components/ui';

const fmtDate = (iso: string) => new Intl.DateTimeFormat('en-IE', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

/** "Your Drop 2026": tap-through story screens, ending with an image to share or save. */
export default function YearReviewPage() {
  const { isAdmin } = useAuth();
  const [params] = useSearchParams();
  const asUser = isAdmin ? params.get('user') ?? undefined : undefined; // admins can preview anyone's
  const data = useAsync(() => fetchYearReview(asUser), [asUser]);
  if (!reviewOpen() && !isAdmin) {
    return (
      <div className="container-page max-w-lg py-16 text-center">
        <p className="text-5xl">🎁</p>
        <h1 className="mt-3 text-3xl font-black">Your Drop 2026 is coming</h1>
        <p className="mt-2 text-ink-soft">Your year at Drop opens on 20 December. See you on the dance floor until then!</p>
        <Link to="/timetable" className="btn-primary mt-6">Book a class</Link>
      </div>
    );
  }
  if (data.loading && !data.data) return <PageSpinner />;
  if (data.error || !data.data) return <div className="container-page py-10"><ErrorNotice error={data.error ?? 'Could not load your year.'} /></div>;
  return <Story r={data.data} />;
}

export function Story({ r }: { r: YearReview }) {
  const navigate = useNavigate();
  const slides = useMemo(() => buildSlides(r), [r]);
  const [i, setI] = useState(0);
  const last = i === slides.length - 1;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') setI((x) => Math.min(slides.length - 1, x + 1)); if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1)); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [slides.length]);
  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black">
      <div className="relative flex h-full w-full max-w-md flex-col overflow-hidden bg-ink text-white">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-600 opacity-60 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-accent-500 opacity-40 blur-3xl" />
        <div className="relative z-10 flex gap-1 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          {slides.map((_, k) => <span key={k} className={`h-1 flex-1 rounded-full ${k <= i ? 'bg-white' : 'bg-white/25'}`} />)}
        </div>
        <button className="absolute right-3 top-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] z-20 rounded-full bg-white/10 px-3 py-1 text-sm font-bold" onClick={() => navigate('/')} aria-label="Close">✕</button>
        <div className={`relative z-10 flex flex-1 flex-col justify-center overflow-y-auto px-6 pb-6 ${last ? '' : 'pointer-events-none'}`}>{slides[i]}</div>
        {!last && (
          <>
            <button className="absolute inset-y-0 left-0 z-0 w-1/3" aria-label="Back" onClick={() => setI(Math.max(0, i - 1))} />
            <button className="absolute inset-y-0 right-0 z-0 w-2/3" aria-label="Next" onClick={() => setI(i + 1)} />
            <p className="relative z-10 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-xs text-white/60">Tap to continue</p>
          </>
        )}
      </div>
    </div>
  );
}

const Big = ({ children }: { children: ReactNode }) => <p className="text-[5.5rem] font-black leading-none text-accent-500">{children}</p>;
const Kicker = ({ children }: { children: ReactNode }) => <p className="text-sm font-extrabold uppercase tracking-widest text-accent-400">{children}</p>;

function buildSlides(r: YearReview): ReactNode[] {
  const name = r.first_name || 'you';
  if (r.classes === 0) {
    return [
      <div key="none" className="text-center">
        <Kicker>Your {r.year} at Drop</Kicker>
        <h1 className="mt-4 text-4xl font-black leading-tight">Your Drop story starts now, {name}.</h1>
        <p className="mt-4 text-white/80">{r.studio_dancers} dancers took {r.studio_classes.toLocaleString('en-IE')} classes at Drop this year. {r.year + 1} is your year to join them.</p>
        <Link to="/timetable" className="btn-accent mt-8 text-lg">Book a class</Link>
      </div>,
    ];
  }
  const fav = r.styles[0];
  const s: ReactNode[] = [
    <div key="hi">
      <Kicker>Your {r.year} at Drop</Kicker>
      <h1 className="mt-4 text-5xl font-black leading-[0.95]">Hey {name},<br />what a year! 🎉</h1>
      <p className="mt-4 text-lg text-white/80">Let’s look back at your {r.year} on the dance floor.</p>
    </div>,
    <div key="classes">
      <Kicker>You danced</Kicker>
      <Big>{r.classes}</Big>
      <p className="text-3xl font-black">{r.classes === 1 ? 'class' : 'classes'}</p>
      <p className="mt-4 text-lg text-white/80">
        {r.top_percent && r.top_percent <= 50 ? <>That puts you in the <strong className="text-white">top {r.top_percent}%</strong> of Drop dancers. 🔥</>
          : r.classes === 1 ? <>Every journey starts with one class. Yours started at Drop. 💛</> : <>Every one of them counts. 💛</>}
      </p>
    </div>,
  ];
  if (fav) {
    s.push(
      <div key="style">
        <Kicker>{r.styles.length === 1 ? 'Loyal to one style' : `You tried ${r.styles.length} styles`}</Kicker>
        <img src={styleArt(fav.slug)} alt="" className="mt-4 w-full max-w-xs rounded-3xl object-cover shadow-2xl" style={{ aspectRatio: '4 / 5' }} />
        <p className="mt-4 text-3xl font-black">{fav.style} was your thing</p>
        <p className="text-white/80">{fav.classes} {fav.classes === 1 ? 'class' : 'classes'}</p>
        {r.styles.length > 1 && (
          <ul className="mt-4 space-y-1.5">
            {r.styles.map((x) => (
              <li key={x.style} className="flex items-center gap-2 text-sm">
                <span className="w-28 shrink-0 truncate font-semibold">{x.style}</span>
                <span className="flex-1"><span className="block h-2.5 rounded-full bg-accent-500" style={{ width: `${Math.max(4, (x.classes / fav.classes) * 100)}%` }} /></span>
                <span className="w-8 text-right text-white/70">{x.classes}</span>
              </li>
            ))}
          </ul>
        )}
      </div>,
    );
  }
  if (r.instructor) {
    s.push(
      <div key="teacher" className="text-center">
        <Kicker>Your favourite instructor</Kicker>
        {r.instructor.photo_url
          ? <img src={r.instructor.photo_url} alt="" className="mx-auto mt-5 h-40 w-40 rounded-full object-cover ring-4 ring-accent-500" />
          : <p className="mx-auto mt-5 flex h-40 w-40 items-center justify-center rounded-full bg-brand-600 text-6xl font-black ring-4 ring-accent-500">{r.instructor.name.charAt(0)}</p>}
        <p className="mt-5 text-4xl font-black">{r.instructor.name}</p>
        <p className="mt-2 text-lg text-white/80">{r.instructor.classes} {r.instructor.classes === 1 ? 'class' : 'classes'} together. 🙌</p>
      </div>,
    );
  }
  s.push(
    <div key="moments">
      <Kicker>Your moments</Kicker>
      <ul className="mt-4 space-y-4">
        {r.first_class && <Moment emoji="🌱" title="First class of the year" text={`${r.first_class.style} on ${fmtDate(r.first_class.date)}`} />}
        {r.busiest_month && r.classes > 1 && <Moment emoji="📅" title="Busiest month" text={`${MONTHS[r.busiest_month.month - 1]}: ${r.busiest_month.classes} ${r.busiest_month.classes === 1 ? 'class' : 'classes'}`} />}
        {r.favourite_day && r.classes > 1 && <Moment emoji="💃" title="Favourite day to dance" text={`${r.favourite_day}s`} />}
        {r.longest_streak_weeks > 1 && <Moment emoji="🔥" title="Longest streak" text={`${r.longest_streak_weeks} weeks in a row`} />}
      </ul>
      <p className="mt-6 text-sm text-white/70">Together, {r.studio_dancers} dancers took {r.studio_classes.toLocaleString('en-IE')} classes at Drop this year.</p>
    </div>,
  );
  s.push(<ShareSlide key="share" r={r} />);
  return s;
}

const Moment = ({ emoji, title, text }: { emoji: string; title: string; text: string }) => (
  <li className="flex gap-3"><span className="text-3xl">{emoji}</span><span><span className="block text-sm font-bold uppercase tracking-wide text-white/60">{title}</span><span className="text-xl font-black">{text}</span></span></li>
);

function ShareSlide({ r }: { r: YearReview }) {
  const toast = useToast();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true; let u: string | null = null;
    renderYearReview(r).then((b) => { if (!live) return; setBlob(b); u = URL.createObjectURL(b); setUrl(u); }).catch(() => toast('Could not make your image', 'error'));
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [r, toast]);
  return (
    <div className="flex flex-col items-center">
      <Kicker>Share your year</Kicker>
      <div className="mt-3 w-full max-w-[16rem] overflow-hidden rounded-2xl shadow-2xl" style={{ aspectRatio: '9 / 16' }}>
        {url ? <img src={url} alt={`My ${r.year} at Drop`} className="h-full w-full" /> : <div className="flex h-full items-center justify-center bg-white/5"><Spinner /></div>}
      </div>
      <div className="mt-4 flex w-full max-w-xs flex-col gap-2">
        <button className="btn-accent text-lg" disabled={!blob || busy} onClick={async () => {
          if (!blob) return; setBusy(true);
          try { const res = await shareYearReview(blob, r.year); if (res === 'saved') toast('Image saved: post it to your Story and tag Drop!'); }
          finally { setBusy(false); }
        }}>{busy && <Spinner />}Share to Instagram & more</button>
        <button className="btn border-2 border-white/30 text-white hover:bg-white/10" disabled={!blob} onClick={() => blob && saveBlob(blob, `my-${r.year}-at-drop.png`)}>Save image</button>
        <Link to="/timetable" className="mt-2 text-center text-sm font-semibold text-accent-400">Book your first class of {r.year + 1} →</Link>
      </div>
    </div>
  );
}
