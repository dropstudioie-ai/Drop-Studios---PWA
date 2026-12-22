import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { ClassSession } from '../api/types';
import { BookingSheet } from '../components/BookingSheet';
import { PageSpinner } from '../components/ui';
import { CalendarIcon, ClockIcon, PinIcon, UsersIcon } from '../components/icons';
import { useAsync } from '../lib/useAsync';
import { addDaysToKey, fmt, formatKey, zonedTime } from '../domain/time';
import { formatPrice } from '../domain/money';
import { STUDIO } from '../config/studio';
import { GUEST_WORKSHOPS, type GuestWorkshop } from '../config/guestWorkshops';

/** A guest instructor's one-night workshop: big hero, the classes, and booking right on the page. */
export default function GuestWorkshopPage({ slug }: { slug: string }) {
  const w = GUEST_WORKSHOPS.find((x) => x.slug === slug)!;
  const classes = useAsync(async () => {
    const list = await api.sessions(zonedTime(w.day).toISOString(), zonedTime(addDaysToKey(w.day, 1)).toISOString());
    return list.filter((s) => s.is_special && s.instructor?.full_name === w.instructorName);
  }, [w.slug]);
  const [open, setOpen] = useState<ClassSession | null>(null);

  useEffect(() => {
    const prev = document.title;
    document.title = `${w.name} · Guest workshop at Drop Studios, ${formatKey(w.day, { day: 'numeric', month: 'long' })}`;
    return () => { document.title = prev; };
  }, [w]);

  const list = classes.data ?? [];
  const past = new Date(`${w.day}T23:59:59Z`) < new Date();

  // Until the owner releases the classes, only staff can see them: everyone else gets a plain "coming soon".
  if (classes.loading && !classes.data) return <PageSpinner />;
  if (classes.data && list.length === 0) {
    return (
      <div className="container-page max-w-lg py-24 text-center">
        <h1 className="font-display text-4xl font-black uppercase">Coming soon</h1>
        <p className="mt-3 text-ink-soft">Something special is on the way. Follow @dropstudios.ie on Instagram to be the first to know.</p>
      </div>
    );
  }

  return (
    <div className="bg-[#0b0b0d] text-white">
      <Hero w={w} classes={list} past={past} onBook={setOpen} />

      <section id="classes" className="container-page py-14 sm:py-20" aria-labelledby="classes-h">
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-accent-500">One night · two classes</p>
        <h2 id="classes-h" className="mt-2 font-display text-4xl font-black uppercase leading-[0.95] sm:text-6xl">Pick your class.<br /><span className="text-accent-500">Or take both.</span></h2>
        {classes.error && <p className="mt-6 text-white/70">Couldn’t load the classes. Please refresh the page.</p>}
        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          {list.map((s) => <ClassPanel key={s.id} w={w} s={s} past={past} onBook={() => setOpen(s)} />)}
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[0.03]">
        <div className="container-page grid gap-6 py-10 sm:grid-cols-3">
          {[
            { icon: <UsersIcon />, title: 'Only 30 places', text: 'Per class. Small enough that she sees everyone.' },
            { icon: <CalendarIcon />, title: 'One night only', text: `${formatKey(w.day, { weekday: 'long', day: 'numeric', month: 'long' })}. She’s in Dublin on her Euro Tour.` },
            { icon: <PinIcon />, title: 'At Drop Studios', text: STUDIO.address || 'Dublin city centre.' },
          ].map((f) => (
            <div key={f.title} className="flex gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-500 text-[#0b0b0d]">{f.icon}</span>
              <div>
                <p className="font-display text-xl font-black uppercase">{f.title}</p>
                <p className="mt-1 text-white/70">{f.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {!past && (
        <section className="container-page py-14 text-center sm:py-20">
          <p className="font-display text-5xl font-black uppercase leading-[0.9] sm:text-8xl">Don’t miss <span className="text-accent-500">{w.name}</span></p>
          <p className="mx-auto mt-4 max-w-xl text-lg text-white/75">
            The first {w.earlyBird.count} tickets for each class are {w.earlyBird.price}. After that, {w.earlyBird.full}.
          </p>
          <a href="#classes" className="btn-accent mt-6 px-10 text-xl">Get your ticket</a>
          <p className="mt-6 text-sm text-white/60">
            Follow her on Instagram: <a href={`https://instagram.com/${w.instagram}`} target="_blank" rel="noreferrer" className="font-semibold text-accent-500">@{w.instagram}</a>
          </p>
        </section>
      )}

      <BookingSheet session={open} onClose={() => setOpen(null)} onChanged={() => void classes.reload()} onOpenSession={(id) => void api.session(id).then(setOpen)} />
    </div>
  );
}

function Hero({ w, classes, past, onBook }: { w: GuestWorkshop; classes: ClassSession[]; past: boolean; onBook: (s: ClassSession) => void }) {
  const days = Math.ceil((zonedTime(w.day).getTime() - Date.now()) / 86_400_000);
  return (
    <section className="relative isolate overflow-hidden">
      <video className="absolute inset-0 -z-20 h-full w-full object-cover opacity-60 lg:left-auto lg:w-1/2" src={w.video} poster={w.poster}
        autoPlay muted loop playsInline preload="metadata" aria-hidden="true" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0b0b0d] via-[#0b0b0d]/70 to-[#0b0b0d]/30 lg:bg-gradient-to-r lg:from-[#0b0b0d] lg:via-[#0b0b0d]/90 lg:to-transparent" />
      <div className="pointer-events-none absolute -left-32 top-1/3 -z-10 h-[28rem] w-[28rem] rounded-full bg-accent-500/30 blur-3xl" />
      <div className="container-page flex min-h-[88vh] flex-col justify-end pb-12 pt-24 sm:pb-16 lg:min-h-[80vh] lg:justify-center">
        <p className="chip w-fit bg-accent-500 font-bold uppercase tracking-[0.2em] text-[#0b0b0d]">Guest workshop</p>
        <h1 className="mt-4 font-display text-[16vw] font-black uppercase leading-[0.82] tracking-tight text-accent-500 sm:text-[9rem] lg:text-[11rem]">{w.name}</h1>
        <p className="mt-4 text-xs font-bold uppercase tracking-[0.25em] text-white/80 sm:text-base sm:tracking-[0.35em]">{w.tagline} · One night only</p>
        <p className="mt-6 font-display text-3xl font-black uppercase sm:text-5xl">{formatKey(w.day, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        {!past && days > 0 && <p className="mt-2 text-white/70">{days === 1 ? 'Tomorrow!' : `${days} days to go`}</p>}

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          {classes.map((s, i) => (
            <button key={s.id} onClick={() => onBook(s)} disabled={past || s.status !== 'scheduled'}
              className={`btn justify-between gap-6 px-6 py-4 text-left text-lg ${i === 0 ? 'bg-white text-[#0b0b0d] hover:bg-white/90' : 'bg-accent-500 text-[#0b0b0d] hover:bg-accent-400'}`}>
              <span>
                <span className="block font-display font-black uppercase">{s.style?.name ?? s.title}</span>
                <span className="block text-sm font-semibold opacity-75">{fmt.time(s.starts_at)}–{fmt.time(s.ends_at)}</span>
              </span>
              <span className="font-display font-black">{s.availability === 'full' ? 'Sold out' : 'Book →'}</span>
            </button>
          ))}
        </div>
        {!past && <EarlyBirdLine w={w} classes={classes} />}
      </div>
    </section>
  );
}

function EarlyBirdLine({ w, classes }: { w: GuestWorkshop; classes: ClassSession[] }) {
  const left = classes.map((s) => s.early_tickets_left ?? 0).reduce((a, b) => a + b, 0);
  if (classes.length === 0) return null;
  return (
    <p className="mt-5 flex items-center gap-2 text-sm font-semibold text-white/85">
      <span className="h-2 w-2 animate-pulse rounded-full bg-accent-500" />
      {left > 0 ? <>Early bird: the first {w.earlyBird.count} tickets per class are {w.earlyBird.price}</> : <>Early-bird tickets are gone. Tickets {w.earlyBird.full}</>}
    </p>
  );
}

function ClassPanel({ w, s, past, onBook }: { w: GuestWorkshop; s: ClassSession; past: boolean; onBook: () => void }) {
  const fig = s.style?.slug ? w.figures[s.style.slug] : undefined;
  const early = s.early_tickets_left != null && s.early_tickets_left > 0 && s.ticket_price_cents === s.early_ticket_price_cents;
  const isHeels = s.style?.slug === 'heels';
  const soldOut = s.availability === 'full';
  const description = useMemo(() => s.event?.description ?? null, [s.event]);
  return (
    <article className={`relative isolate flex flex-col overflow-hidden rounded-[2rem] sm:min-h-[34rem] ${isHeels ? 'bg-accent-500 text-[#0b0b0d]' : 'bg-[#17171b] text-white ring-1 ring-white/10'}`}>
      {fig && (
        <div className="relative h-80 overflow-hidden sm:absolute sm:inset-0 sm:-z-20 sm:h-auto">
          <img src={fig} alt={`${w.name} dancing`} loading="lazy" className="pointer-events-none absolute -bottom-24 left-1/2 h-[125%] w-auto max-w-none -translate-x-1/2 object-contain object-bottom drop-shadow-2xl sm:bottom-0 sm:left-auto sm:right-[-8%] sm:h-[92%] sm:max-h-[640px] sm:translate-x-0" />
          <div className={`absolute inset-x-0 bottom-0 h-24 sm:hidden ${isHeels ? 'bg-gradient-to-t from-accent-500' : 'bg-gradient-to-t from-[#17171b]'}`} />
        </div>
      )}
      <div className={`absolute inset-y-0 left-0 -z-10 hidden w-2/3 sm:block ${isHeels ? 'bg-gradient-to-r from-accent-500 via-accent-500/80 to-transparent' : 'bg-gradient-to-r from-[#17171b] via-[#17171b]/80 to-transparent'}`} />
      <div className="relative flex flex-1 flex-col p-7 sm:max-w-[58%] sm:p-10">
        <p className={`text-xs font-bold uppercase tracking-[0.3em] ${isHeels ? 'text-[#0b0b0d]/70' : 'text-accent-500'}`}>{fmt.weekdayLong(s.starts_at)}</p>
        <h3 className="mt-2 font-display text-5xl font-black uppercase leading-[0.9] sm:text-6xl">{s.style?.slug === 'choreography' ? <>Choreo<br />graphy</> : (s.style?.name ?? s.title)}</h3>
        <p className="mt-3 flex items-center gap-2 font-display text-2xl font-black"><ClockIcon className="h-6 w-6" />{fmt.time(s.starts_at)}–{fmt.time(s.ends_at)}</p>
        {description && <p className={`mt-4 text-sm sm:text-base ${isHeels ? 'text-[#0b0b0d]/80' : 'text-white/75'}`}>{description}</p>}
        <div className="mt-auto pt-8">
          {s.ticket_price_cents != null && (
            <p className="flex items-baseline gap-3">
              <span className="font-display text-4xl font-black">{formatPrice(s.ticket_price_cents)}</span>
              {early && s.full_ticket_price_cents != null && <span className="text-lg font-semibold line-through opacity-60">{formatPrice(s.full_ticket_price_cents)}</span>}
            </p>
          )}
          {early && <p className="mt-1 text-sm font-bold">Early bird: only {s.early_tickets_left} left at this price</p>}
          {!early && s.availability === 'almost_full' && <p className="mt-1 text-sm font-bold">Almost full</p>}
          <button onClick={onBook} disabled={past || soldOut || s.status !== 'scheduled'}
            className={`btn mt-4 w-full px-8 py-4 text-lg font-black uppercase sm:w-auto ${isHeels ? 'bg-[#0b0b0d] text-white hover:bg-black' : 'bg-accent-500 text-[#0b0b0d] hover:bg-accent-400'}`}>
            {past ? 'Finished' : soldOut ? 'Sold out' : 'Buy ticket'}
          </button>
        </div>
      </div>
    </article>
  );
}
