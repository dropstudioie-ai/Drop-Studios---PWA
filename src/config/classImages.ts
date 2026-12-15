import { localDateKey } from '../domain/time';
// Class artwork in public/classes. Only images the studio has approved are listed here;
// other styles show their colour card until theirs is approved.
const APPROVED = new Set(['heels', 'fitdance', 'hip-hop', 'commercial', 'choreography', 'jazz-funk', 'reggaeton']);

export function classImage(slug: string | null | undefined): { card: string; wide: string } | null {
  if (!slug || !APPROVED.has(slug)) return null;
  return { card: `/classes/${slug}.webp`, wide: `/classes/${slug}-wide.webp` };
}

// Instructor-specific artwork: their own photo on their classes, optionally a colour per weekday.
// style slug -> instructor id -> file stem, or { weekday (0 = Sun) -> file stem }.
const BY_INSTRUCTOR: Record<string, Record<string, string | Record<number, string>>> = {
  fitdance: {
    // João Zublin: Tuesday pink, Thursday green, Saturday red.
    'f492a29e-4d0b-49de-b8ae-5683b6ef182a': { 2: 'fitdance-joao-pink', 4: 'fitdance-joao-green', 6: 'fitdance-joao-red' },
  },
};
const FALLBACK_DAY: Record<string, string> = { 'f492a29e-4d0b-49de-b8ae-5683b6ef182a': 'fitdance-joao-pink' };

/** The instructor's own artwork for a style (weekday 0 = Sun picks the colour), or null when they have none. */
export function instructorArt(slug: string | null | undefined, instructorId: string | null | undefined, weekday = -1): { card: string; wide: string } | null {
  const entry = slug && instructorId ? BY_INSTRUCTOR[slug]?.[instructorId] : undefined;
  const own = typeof entry === 'string' ? entry : entry ? entry[weekday] ?? FALLBACK_DAY[instructorId!] : undefined;
  return own ? { card: `/classes/${own}.webp`, wide: `/classes/${own}-wide.webp` } : null;
}

/** The image for one class: the instructor's own if they have one, else the style's. */
export function sessionImage(slug: string | null | undefined, instructorId: string | null | undefined, startsAt?: string) {
  const day = startsAt ? new Date(`${localDateKey(new Date(startsAt))}T12:00:00Z`).getUTCDay() : -1;
  return instructorArt(slug, instructorId, day) ?? classImage(slug);
}

// Real photos from each style's classes (public/studio/photo-N.webp), shown on the class page.
// [photo, vertical focus %] where the dancers sit lower in the frame (high ceilings).
const CLASS_PHOTOS: Record<string, (number | [number, number])[]> = {
  fitdance: [26, 47, [74, 30], 39, [78, 30], 36, [79, 25], 40, [75, 30], [82, 30], 27, [76, 30], [81, 25], 30, [83, 30], [84, 30], [77, 30], [80, 35], [85, 25], [86, 30]],   // João Zublin's class
  reggaeton: [53, 55, 51],   // Humberto's class
  commercial: [[87, 25], [88, 35], [89, 30], [90, 30], [91, 30], [92, 30], [93, 30], [94, 30], [95, 30], [96, 35]],   // Alex's class
  heels: [[97, 30], [98, 20], [99, 30], [100, 30], [101, 50], [102, 50], [103, 50], [104, 20], [105, 20], [106, 25], [107, 30], [108, 55], [109, 25], [110, 40], [111, 35], [112, 25], [113, 0], [114, 0], [115, 5], [116, 5], [117, 25], [118, 30], [119, 20], [120, 25], [121, 25]],   // Heels class
  'hip-hop': [[61, 80], [58, 85], [60, 85], [63, 85], [57, 55], [66, 50], [68, 60], [70, 40], [71, 45], [69, 60], [72, 30], [73, 60]],   // Ana Souto's class
};

const CLASS_GROUP_PHOTO: Record<string, number> = { fitdance: 50 };

/** A wide group photo of the whole class, shown above the class photos. */
export function classGroupPhoto(slug: string | null | undefined): string | null {
  const n = slug ? CLASS_GROUP_PHOTO[slug] : undefined;
  return n ? `/studio/photo-${n}.webp` : null;
}

export function classPhotos(slug: string | null | undefined): { src: string; focus: string }[] {
  return (slug ? CLASS_PHOTOS[slug] ?? [] : []).map((x) => {
    const [n, y] = Array.isArray(x) ? x : [x, 0];
    return { src: `/studio/photo-${n}.webp`, focus: `50% ${y}%` };
  });
}
