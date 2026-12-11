import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAsync } from '../lib/useAsync';
import { cutoffLabel, DEFAULT_POLICY } from '../domain/booking';
import { durationLabel } from '../domain/plans';
import { STUDIO } from '../config/studio';

/** /wellhub: how to come to Drop with a Wellhub membership. */
export function WellhubInfo() {
  const settings = useAsync(() => api.settings(), []);
  const windowDays = settings.data?.booking_window_days ?? 21;
  const cutoff = cutoffLabel(settings.data?.cancellation_cutoff_minutes ?? DEFAULT_POLICY.cancellation_cutoff_minutes);

  return (
    <article className="container-page max-w-3xl py-8 sm:py-12">
      <h1 className="text-3xl font-black sm:text-4xl">Coming to Drop with Wellhub</h1>
      <p className="mt-3 text-lg text-ink-soft">
        If your employer gives you Wellhub, you can dance at Drop with it. Book and check in through the Wellhub app, so you don’t need a Drop membership.
      </p>

      <section className="mt-8 space-y-6">
        <div>
          <h2 className="text-xl font-black">1. Find us on Wellhub</h2>
          <p className="mt-1 text-ink-soft">
            Search for <strong>{STUDIO.name}</strong> in the Wellhub app. Every dance style on our timetable is there, with the same times and teachers as on
            our <Link className="font-semibold text-brand-700" to="/timetable">timetable</Link>. Whether Drop is part of your plan depends on your Wellhub plan; the app shows you.
          </p>
        </div>

        <div>
          <h2 className="text-xl font-black">2. Book your class</h2>
          <p className="mt-1 text-ink-soft">
            Book in the Wellhub app, up to {durationLabel(windowDays)} ahead. Members and Wellhub guests share the same spots, so if the class is full the app will tell you
            straight away. With Wellhub you can take <strong>one Drop class a day</strong>, so a second booking for the same day is turned down.
          </p>
        </div>

        <div>
          <h2 className="text-xl font-black">3. Check in on the Wellhub app when you arrive</h2>
          <p className="mt-1 text-ink-soft">
            When you get to the studio, check in on the Wellhub app. You can do this from an hour before the class until it ends. Your teacher will see you on the class list.
            Please check in every time, even if your teacher has already ticked you off. Your visit only counts once you’ve checked in on the app.
          </p>
        </div>

        <div>
          <h2 className="text-xl font-black">No booking? Just come</h2>
          <p className="mt-1 text-ink-soft">
            If a class is on and has space, you can turn up and check in on the Wellhub app without booking, and you’re in (as long as it’s your only class with us that day).
            If it’s full, we can’t fit you in, so booking ahead is the safest way to get a spot.
          </p>
        </div>

        <div>
          <h2 className="text-xl font-black">Can’t make it?</h2>
          <p className="mt-1 text-ink-soft">
            Cancel in the Wellhub app at least <strong>{cutoff} before</strong> the class so someone else can have your spot. Cancelling later than that, or not turning up,
            is handled under Wellhub’s own rules for late cancellations and no-shows.
          </p>
        </div>

        <div>
          <h2 className="text-xl font-black">Good to know</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-soft">
            <li>We’re at <a className="font-semibold text-brand-700" href={STUDIO.mapsUrl} target="_blank" rel="noreferrer">{STUDIO.address}</a>. On your first visit, introduce yourself at reception when you arrive.</li>
            <li>If we have to cancel a class, Wellhub lets you know and your booking is cancelled for you.</li>
            <li>
              Wellhub shares your name, email and Wellhub ID with us so we know who’s coming. See section 10 of our{' '}
              <Link className="font-semibold text-brand-700" to="/privacy">Privacy Policy</Link>. Our <Link className="font-semibold text-brand-700" to="/code-of-behaviour">Code of Behaviour</Link> applies to everyone in the studio.
            </li>
            <li>
              Love it? You can also get a <Link className="font-semibold text-brand-700" to="/memberships">Drop membership</Link> and book in the Drop app instead.
            </li>
          </ul>
        </div>

        <p className="text-sm text-muted">
          Questions? Email <a className="font-semibold text-brand-700" href={`mailto:${STUDIO.email}`}>{STUDIO.email}</a> or call{' '}
          <a className="font-semibold text-brand-700" href={STUDIO.phoneHref}>{STUDIO.phone}</a>. For Wellhub app or plan questions, contact Wellhub.
        </p>
      </section>
    </article>
  );
}
