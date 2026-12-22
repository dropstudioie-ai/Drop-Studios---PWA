import { Link } from 'react-router-dom';
import { addDaysToKey, formatKey, zonedTime } from '../domain/time';
import { api } from '../api';
import { useAsync } from '../lib/useAsync';
import type { GuestWorkshop } from '../config/guestWorkshops';

/** Big feature on the home page while a guest workshop is coming up. */
export function GuestWorkshopBanner({ w }: { w: GuestWorkshop }) {
  // Shown only once the classes are released (hidden classes don't come back for members and visitors).
  const live = useAsync(async () => {
    const list = await api.sessions(zonedTime(w.day).toISOString(), zonedTime(addDaysToKey(w.day, 1)).toISOString());
    return list.some((s) => s.is_special && s.instructor?.full_name === w.instructorName);
  }, [w.slug]);
  if (!live.data) return null;
  return (
    <section className="relative isolate overflow-hidden bg-[#0b0b0d] text-white" aria-labelledby="guest-h">
      <div className="pointer-events-none absolute right-[-10%] top-1/2 -z-10 h-[36rem] w-[36rem] -translate-y-1/2 rounded-full bg-accent-500/35 blur-3xl" />
      <div className="container-page grid items-end gap-4 pt-10 sm:pt-12 md:grid-cols-[1.2fr_1fr]">
        <div className="pb-10 sm:pb-14">
          <p className="chip w-fit bg-accent-500 font-bold uppercase tracking-[0.2em] text-[#0b0b0d]">Guest workshop · {formatKey(w.day, { day: 'numeric', month: 'short' })}</p>
          <h2 id="guest-h" className="mt-3 font-display text-[16vw] font-black uppercase leading-[0.82] text-accent-500 sm:text-8xl lg:text-9xl">{w.name}</h2>
          <p className="mt-3 text-xs font-bold uppercase tracking-[0.25em] text-white/80 sm:text-sm sm:tracking-[0.3em]">{w.tagline} · One night only</p>
          <p className="mt-4 max-w-md text-lg text-white/80">Two classes, one night: <strong className="text-white">Choreography</strong> and <strong className="text-white">Heels</strong>. Only 30 places per class.</p>
          <Link to={`/${w.slug}`} className="btn-accent mt-6 px-8 text-lg">Get tickets →</Link>
        </div>
        <img src={w.heroFigure} alt={`${w.name}, guest instructor`} className="mx-auto -mb-1 h-[22rem] w-auto object-contain object-bottom sm:h-[30rem]" />
      </div>
    </section>
  );
}
