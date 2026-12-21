import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../lib/useAsync';
import { fetchYearReview, MONTHS, recapArt, renderYearReview, reviewOpen, saveBlob, shareYearReview, styleArt, type YearReview } from '../lib/yearReview';
import { drawDancer, drawFrame, loadVideoAssets, makeTimeline, recordYearVideo, VIDEO_H, VIDEO_W, videoSeconds, type VideoAssets } from '../lib/yearReviewVideo';
import { fetchCartoon, type CartoonTraits } from '../lib/cartoonAvatar';
import { fetchFigure } from '../lib/recapFigure';
import { logRecap, type RecapEvent } from '../lib/recapStats';
import { ErrorNotice, PageSpinner, Spinner, useToast } from '../components/ui';

const fmtDate = (iso: string) => new Intl.DateTimeFormat('en-IE', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

/** "Your Drop 2026": tap-through story screens, ending with an image to share or save. */
export default function YearReviewPage() {
  const { isAdmin, session } = useAuth();
  const [params] = useSearchParams();
  const asUser = isAdmin ? params.get('user') ?? undefined : undefined; // admins can preview anyone's
  const data = useAsync(() => fetchYearReview(asUser), [asUser]);
  const uid = asUser ?? session?.user.id;
  // The dancer's head is a cartoon of them: Claude picks the features from their photo once, then they're saved.
  // The photo itself is never put on the dancer; without a cartoon the head shows their initial.
  const cartoon = useAsync(() => (uid ? fetchCartoon(asUser) : Promise.resolve(null)), [uid]);
  // The top 10 also have a collectible figure of themselves (private to them).
  const figure = useAsync(() => (data.data?.gift?.top_rank ? fetchFigure(uid) : Promise.resolve(null)), [uid, data.data?.gift?.top_rank]);
  const look = useMemo<Look>(() => (cartoon.loading || figure.loading ? undefined : { photo: null, cartoon: cartoon.data ?? null, figure: figure.data ?? null }),
    [cartoon.loading, cartoon.data, figure.loading, figure.data]);
  // Members' own visits are counted (admins previewing someone's aren't).
  const track = !asUser;
  useEffect(() => { if (track && data.data) logRecap('open'); }, [track, data.data]);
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
  return <Story r={data.data} look={look} onEvent={track ? logRecap : undefined} />;
}

/** How the dancer looks: undefined while it's still being worked out. */
export type Look = { photo: string | null; cartoon: CartoonTraits | null; figure?: string | null } | undefined;

const PLAIN: Look = { photo: null, cartoon: null, figure: null };

/** Seconds each story screen stays up before moving on by itself. */
const SLIDE_SECONDS = 6;

export function Story({ r, look = PLAIN, onEvent }: { r: YearReview; look?: Look; onEvent?: (e: RecapEvent) => void }) {
  const navigate = useNavigate();
  const art = useAsync(() => recapArt(r).catch(() => styleArt(r.styles[0]?.slug)), [r]);
  // Their dancing cartoon is on every screen, not just the last one.
  const [assets, setAssets] = useState<VideoAssets | null>(null);
  useEffect(() => {
    let live = true; setAssets(null);
    if (look && r.classes > 0) loadVideoAssets(look.photo, r.first_name || '?', look.cartoon, look.figure ?? null).then((a) => live && setAssets(a));
    return () => { live = false; };
  }, [r, look]);
  const slides = useMemo(() => buildSlides(r, look, art.data ?? styleArt(r.styles[0]?.slug), onEvent), [r, look, art.data, onEvent]);
  const [i, setI] = useState(0);
  const last = i === slides.length - 1;
  const slideKey = (slides[i] as { key?: string } | undefined)?.key;
  useEffect(() => { if (slideKey === 'top10') onEvent?.('top10'); else if (last) onEvent?.('end'); }, [slideKey, last, onEvent]);
  // Moves on like an Instagram story; tapping still goes back and forward.
  useEffect(() => {
    if (last) return;
    const id = window.setTimeout(() => setI((x) => Math.min(slides.length - 1, x + 1)), SLIDE_SECONDS * 1000);
    return () => window.clearTimeout(id);
  }, [i, last, slides.length]);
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
          {slides.map((_, k) => (
            <span key={k} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
              {k < i || (k === i && last) ? <span className="block h-full w-full bg-white" />
                : k === i ? <span key={i} className="recap-bar block h-full bg-white" style={{ animationDuration: `${SLIDE_SECONDS}s` }} /> : null}
            </span>
          ))}
        </div>
        <button className="absolute right-3 top-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] z-20 rounded-full bg-white/10 px-3 py-1 text-sm font-bold" onClick={() => navigate('/')} aria-label="Close">✕</button>
        <div key={i} className={`recap-in relative z-10 flex flex-1 flex-col justify-center overflow-y-auto px-6 pb-4 ${last ? '' : 'pointer-events-none'}`}>{slides[i]}</div>
        {!last && assets && i > 0 && (slides[i] as { key?: string } | undefined)?.key !== 'top10' && <MiniDancer assets={assets} />}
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

/** Counts up to n when the screen appears. */
function CountUp({ n }: { n: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(n); return; }
    const start = performance.now(); let raf = 0;
    const tick = () => { const u = Math.min(1, (performance.now() - start) / 1400); setV(Math.round(n * (1 - (1 - u) ** 3))); if (u < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return <>{v}</>;
}

/** Their cartoon dancing on the beat (no background), cut from the video's stage. */
function DancerCanvas({ assets, className }: { assets: VideoAssets; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d'); if (!g) return;
    const start = performance.now(); let raf = 0;
    const tick = () => {
      g.clearRect(0, 0, VIDEO_W, 1140);
      g.save(); g.translate(0, -780); drawDancer(g, ((performance.now() - start) / 1000) % 12, assets); g.restore();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [assets]);
  return <canvas ref={ref} width={VIDEO_W} height={1140} className={className} aria-hidden="true" />;
}

const MiniDancer = ({ assets }: { assets: VideoAssets }) => (
  <div className="pointer-events-none relative z-0 flex h-[24vh] shrink-0 justify-center"><DancerCanvas assets={assets} className="h-full w-auto" /></div>
);

function buildSlides(r: YearReview, look: Look, artSrc: string, onEvent?: (e: RecapEvent) => void): ReactNode[] {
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
  const rank = r.gift?.top_rank;
  const s: ReactNode[] = [
    <div key="hi">
      <Kicker>Your {r.year} at Drop</Kicker>
      <h1 className="mt-4 text-5xl font-black leading-[0.95]">Hey {name},<br />what a year! 🎉</h1>
      <p className="mt-4 text-lg text-white/80">Let’s look back at your {r.year} on the dance floor.</p>
    </div>,
    <div key="classes">
      <Kicker>You danced</Kicker>
      <Big><CountUp n={r.classes} /></Big>
      <p className="text-3xl font-black">{r.classes === 1 ? 'class' : 'classes'}</p>
      <p className="mt-4 text-lg text-white/80">
        {r.top_percent && r.top_percent <= 50 ? <>That puts you in the <strong className="text-white">top {r.top_percent}%</strong> of Drop dancers. 🔥</>
          : r.classes === 1 ? <>Every journey starts with one class. Yours started at Drop. 💛</> : <>Every one of them counts. 💛</>}
      </p>
    </div>,
  ];
  if (rank) {
    s.push(
      <div key="top10" className="text-center">
        <Kicker>👑 Drop {r.year} top 10</Kicker>
        <p className="recap-glow mt-2 text-6xl font-black leading-none text-[#ffc83d]">#{rank}</p>
        <div className="recap-stage relative mx-auto mt-3 flex h-[52vh] items-center justify-center">
          <span className="recap-rays pointer-events-none absolute inset-[-30%]" aria-hidden="true" />
          {look?.figure
            // never shown above its real size (1024×1536): it only ever shrinks to fit the screen
            ? <img src={look.figure} alt={`${name}'s Drop top 10 collectible figure`} className="recap-figure relative h-full w-auto max-w-full object-contain" style={{ maxHeight: 1536 }} />
            : <span className="recap-figure relative flex aspect-square h-[70%] flex-col items-center justify-center rounded-full border-[10px] border-[#ffc83d] bg-[#15151b] font-black text-[#ffc83d]"><span className="text-7xl">#{rank}</span><span className="text-sm tracking-widest">TOP 10 · {r.year}</span></span>}
        </div>
        <p className="mt-2 text-base text-white/80">One of the 10 dancers who came to the most classes this year. Legend. 🏆</p>
      </div>,
    );
  }
  if (fav) {
    s.push(
      <div key="style">
        <Kicker>{r.styles.length === 1 ? 'Loyal to one style' : `You tried ${r.styles.length} styles`}</Kicker>
        <img src={artSrc} alt="" className="mt-3 w-full max-w-[9.5rem] rounded-3xl object-cover shadow-2xl" style={{ aspectRatio: '4 / 5' }} />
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
  if (r.gift && (r.gift.cashback_percent || r.gift.friend_pass)) {
    const gf = r.gift;
    s.push(
      <div key="gift">
        <Kicker>A gift for you 🎁</Kicker>
        <p className="mt-3 text-lg text-white/80">Thank you for dancing with Drop in {r.year}.</p>
        {gf.top_rank && (
          <div className="mt-5 rounded-3xl bg-white/10 p-5">
            <p className="text-sm font-bold uppercase tracking-wide text-accent-400">🏆 Top 10 dancer · #{gf.top_rank}</p>
            <p className="mt-1 text-3xl font-black">1 free class + a friend free</p>
            <p className="mt-1 text-white/80">Your “Top 10 gift” pass arrives on 1 January. Book any January class with it and add your friend’s name.</p>
          </div>
        )}
        {gf.cashback_percent && (
          <div className="mt-4 rounded-3xl bg-white/10 p-5">
            <p className="text-5xl font-black text-accent-500">{gf.cashback_percent}% back</p>
            <p className="mt-1 text-xl font-black">on your next membership</p>
            <p className="mt-1 text-white/80">
              {gf.cashback_status === 'sent' ? 'Done! We’ve refunded it to your card.'
                : 'Pay for your next membership by 31 January (or your monthly payment goes through) and we refund 10% to your card automatically.'}
            </p>
          </div>
        )}
      </div>,
    );
  }
  s.push(<ShareSlide key="share" r={r} look={look} onEvent={onEvent} />);
  return s;
}

const Moment = ({ emoji, title, text }: { emoji: string; title: string; text: string }) => (
  <li className="flex gap-3"><span className="text-3xl">{emoji}</span><span><span className="block text-sm font-bold uppercase tracking-wide text-white/60">{title}</span><span className="text-xl font-black">{text}</span></span></li>
);

/** Plays the dancing-avatar animation on a loop, scaled down to fit the screen. */
function YearVideo({ r, assets }: { r: YearReview; assets: VideoAssets }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d'); if (!g) return;
    const tl = makeTimeline(r);
    const start = performance.now(); let raf = 0;
    const tick = () => { drawFrame(g, ((performance.now() - start) / 1000) % videoSeconds(r), r, assets, tl); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [r, assets]);
  return <canvas ref={ref} width={VIDEO_W} height={VIDEO_H} className="h-full w-full" aria-label={`My ${r.year} at Drop, animated`} />;
}

function ShareSlide({ r, look, onEvent }: { r: YearReview; look: Look; onEvent?: (e: RecapEvent) => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<'video' | 'image'>('video');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [assets, setAssets] = useState<VideoAssets | null>(null);
  const [video, setVideo] = useState<{ blob: Blob; ext: string } | null>(null);
  const [rec, setRec] = useState<number | null>(null); // recording progress, 0–1
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true; let u: string | null = null;
    renderYearReview(r).then((b) => { if (!live) return; setBlob(b); u = URL.createObjectURL(b); setUrl(u); }).catch(() => toast('Could not make your image', 'error'));
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [r, toast]);
  useEffect(() => {
    let live = true; setVideo(null); setAssets(null);
    if (look) loadVideoAssets(look.photo, r.first_name || '?', look.cartoon, look.figure ?? null).then((a) => live && setAssets(a));
    return () => { live = false; };
  }, [r, look]);

  const makeVideo = async () => {
    if (video) return video;
    if (!assets) return null;
    setRec(0);
    try { const v = await recordYearVideo(r, assets, setRec); setVideo(v); onEvent?.('video'); return v; }
    catch (e) { toast((e as Error).message || 'Could not make your video', 'error'); return null; }
    finally { setRec(null); }
  };
  const share = async () => {
    setBusy(true);
    try {
      if (mode === 'image') { if (!blob) return; const res = await shareYearReview(blob, r.year); if (res !== 'cancelled') onEvent?.('share'); if (res === 'saved') toast('Image saved: post it to your Story and tag Drop!'); return; }
      // Phones only open the share sheet straight after a tap, so making the video and sharing it are two taps.
      if (!video) { if (await makeVideo()) toast('Your video is ready! Tap Share to post it.'); return; }
      const res = await shareYearReview(video.blob, r.year, video.ext); if (res !== 'cancelled') onEvent?.('share'); if (res === 'saved') toast('Video saved: post it to your Story and tag Drop!');
    } finally { setBusy(false); }
  };
  const save = async () => {
    if (mode === 'image') { if (blob) saveBlob(blob, `my-${r.year}-at-drop.png`); return; }
    setBusy(true);
    try { const v = await makeVideo(); if (v) saveBlob(v.blob, `my-${r.year}-at-drop.${v.ext}`); } finally { setBusy(false); }
  };
  const ready = mode === 'image' ? Boolean(blob) : Boolean(assets);
  return (
    <div className="flex flex-col items-center">
      <Kicker>Share your year</Kicker>
      <div className="mt-3 flex rounded-full bg-white/10 p-1 text-sm font-bold" role="tablist">
        {(['video', 'image'] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} disabled={busy} className={`rounded-full px-4 py-1.5 ${mode === m ? 'bg-white text-ink' : 'text-white/80'}`} onClick={() => setMode(m)}>
            {m === 'video' ? '🕺 Video' : '🖼️ Image'}
          </button>
        ))}
      </div>
      <div className="relative mt-3 w-full max-w-[15rem] overflow-hidden rounded-2xl shadow-2xl" style={{ aspectRatio: '9 / 16' }}>
        {mode === 'video'
          ? (assets ? <YearVideo r={r} assets={assets} /> : <div className="flex h-full items-center justify-center bg-white/5"><Spinner /></div>)
          : (url ? <img src={url} alt={`My ${r.year} at Drop`} className="h-full w-full" /> : <div className="flex h-full items-center justify-center bg-white/5"><Spinner /></div>)}
        {rec !== null && (
          <div className="absolute inset-x-0 bottom-0 bg-black/70 p-3 text-center text-xs font-bold">
            Making your video… {Math.round(rec * 100)}%
            <span className="mt-1.5 block h-1.5 rounded-full bg-white/20"><span className="block h-full rounded-full bg-accent-500" style={{ width: `${rec * 100}%` }} /></span>
          </div>
        )}
      </div>
      <div className="mt-4 flex w-full max-w-xs flex-col gap-2">
        <button className="btn-accent text-lg" disabled={!ready || busy} onClick={share}>{busy && <Spinner />}{mode === 'video' && !video ? '🎬 Make my video' : 'Share to Instagram & more'}</button>
        <button className="btn border-2 border-white/30 text-white hover:bg-white/10" disabled={!ready || busy} onClick={save}>Save {mode}</button>
        <Link to="/timetable" className="mt-2 text-center text-sm font-semibold text-accent-400">Book your first class of {r.year + 1} →</Link>
      </div>
    </div>
  );
}
