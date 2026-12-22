const STORAGE = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public`;

export interface GuestWorkshop {
  /** The page lives at /<slug>. */
  slug: string;
  name: string;
  /** The guest's name as it is on the instructors list: her classes are found by it. */
  instructorName: string;
  /** Studio date, YYYY-MM-DD. */
  day: string;
  tagline: string;
  instagram: string;
  /** Muted background loop for the hero (portrait). */
  video: string;
  poster: string;
  /** Cut-outs: one for the hero, one per class keyed by the style slug. */
  heroFigure: string;
  figures: Record<string, string>;
  earlyBird: { price: string; full: string; count: number };
}

export const GUEST_WORKSHOPS: GuestWorkshop[] = [
  {
    slug: 'janeeva',
    name: 'Janeeva',
    instructorName: 'Janeeva',
    day: '2027-02-03',
    tagline: 'Euro Tour · Dublin',
    instagram: 'janeeva_pettway',
    video: `${STORAGE}/assistant-media/web/janeeva/hero.mp4`,
    poster: `${STORAGE}/event-art/janeeva/hero.jpg`,
    heroFigure: `${STORAGE}/event-art/janeeva/fig-14.webp`,
    figures: {
      choreography: `${STORAGE}/event-art/janeeva/fig-17.webp`,
      heels: `${STORAGE}/event-art/janeeva/fig-34.webp`,
    },
    earlyBird: { price: '€20', full: '€25', count: 10 },
  },
];

/** The next guest workshop that hasn't happened yet (shown on the home page). */
export function upcomingGuestWorkshop(now = new Date()): GuestWorkshop | null {
  return GUEST_WORKSHOPS.find((w) => new Date(`${w.day}T23:59:59Z`) > now) ?? null;
}
