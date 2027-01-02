import { supabase } from './supabase';
import { instructorArt } from '../config/classImages';

export interface YearReview {
  year: number;
  first_name: string;
  classes: number;
  top_percent: number | null;
  studio_classes: number;
  studio_dancers: number;
  styles: { style: string; classes: number; slug: string | null }[];
  instructor: { name: string; classes: number; photo_url: string | null } | null;
  first_class: { date: string; style: string } | null;
  busiest_month: { month: number; classes: number } | null;
  favourite_day: string | null;
  longest_streak_weeks: number;
  /** The Drop Recap gift revealed at the end of the video (null: none). */
  gift?: RecapGift | null;
}

/** 10% back on the next membership payment (active members on 20 Dec), and/or a free January class + friend (top 10). */
export interface RecapGift {
  cashback_percent: number | null;
  cashback_status: 'pending' | 'sent' | 'failed' | null;
  cashback_cents: number | null;
  top_rank: number | null;
  friend_pass: boolean;
  until: string;
  preview: boolean;
}

/** Year-in-review screens go live on this day (admins can preview before). */
export const REVIEW_YEAR = 2026;
export const REVIEW_FROM = '2026-12-20';
// Closed early (2 Jan 2027). The recap code and every member's 2026 data stay for next year:
// set REVIEW_YEAR and the dates again in December, and put YearReviewBanner back on Home.
export const REVIEW_UNTIL = '2027-01-02';

export const reviewOpen = (now = new Date()) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Dublin' }).format(now);
  return today >= REVIEW_FROM && today < REVIEW_UNTIL;
};

export async function fetchYearReview(userId?: string): Promise<YearReview> {
  const args = userId ? { p_user_id: userId } : {};
  const [{ data, error }, gift] = await Promise.all([
    supabase.rpc('my_year_review', { p_year: REVIEW_YEAR, ...args }),
    supabase.rpc('my_recap_gift', args).then((x) => (x.error ? null : (x.data as RecapGift | null)), () => null),
  ]);
  if (error) throw new Error(error.message);
  return { ...(data as YearReview), gift: hasGift(gift) ? gift : null };
}

export const hasGift = (g: RecapGift | null | undefined): g is RecapGift => Boolean(g && (g.cashback_percent || g.friend_pass));

const ART = new Set(['choreography', 'commercial', 'fitdance', 'heels', 'hip-hop', 'jazz-funk', 'reggaeton']);
/** Drop's class artwork (1080×1350) for a style, or a studio photo (1125×2000) when a style has none. */
export const styleArt = (slug: string | null | undefined) => (slug && ART.has(slug) ? `/classes/${slug}.webp` : '/studio/photo-61.webp');

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The recap's artwork: when their favourite instructor has their own artwork for their favourite style
 * (João on FitDance), use it so the photo matches the name; the colour follows their favourite day. Else the style's.
 */
export async function recapArt(r: YearReview, instructorId?: string | null): Promise<string> {
  const fav = r.styles[0];
  let id = instructorId;
  if (id === undefined && fav?.slug && r.instructor?.name) {
    const { data } = await supabase.from('instructors').select('id').eq('full_name', r.instructor.name).maybeSingle();
    id = (data as { id: string } | null)?.id ?? null;
  }
  return instructorArt(fav?.slug, id, r.favourite_day ? WEEKDAYS.indexOf(r.favourite_day) : -1)?.card ?? styleArt(fav?.slug);
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const loadImg = async (src: string) => {
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src;
  await img.decode().catch(() => null);
  return img.naturalWidth ? img : null;
};

/**
 * The shareable Story (1080×1920): their favourite style's artwork, the number of classes in big type,
 * styles tried, favourite instructor and how they rank. Photos are never drawn above 100% of their pixels.
 */
export async function renderYearReview(r: YearReview, artSrc?: string): Promise<Blob> {
  const HEAD = '"Archivo Variable", Archivo, "Inter Variable", sans-serif', BODY = '"Inter Variable", Inter, sans-serif';
  await Promise.all([`900 200px ${HEAD}`, `800 44px ${BODY}`, `600 36px ${BODY}`, `900 64px ${HEAD}`].map((f) => document.fonts.load(f).catch(() => null)));
  await document.fonts.ready;
  const W = 1080, H = 1920, ORANGE = '#ff7a00', BLUE = '#1f43e6', INK = '#0b1020';
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = INK; g.fillRect(0, 0, W, H);
  // Soft colour glows, like the app's home screen.
  const glow = (x: number, y: number, rad: number, col: string) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(11,16,32,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  };
  glow(W + 60, 120, 620, 'rgba(31,67,230,0.55)');
  glow(-80, H - 260, 640, 'rgba(255,122,0,0.38)');

  g.fillStyle = ORANGE; g.font = `800 44px ${BODY}`; g.textBaseline = 'alphabetic';
  g.fillText(`MY ${r.year} AT DROP`, 120, 118);

  // Favourite style's artwork in a card (840×1050 from 1080×1350 = 78%; a studio photo is cropped, never enlarged).
  const fav = r.styles[0];
  const art = await loadImg(artSrc ?? await recapArt(r).catch(() => styleArt(fav?.slug)));
  const hasArt = Boolean(fav?.slug && ART.has(fav.slug));
  const ax = 120, ay = 160, aw = 840, ah = 1050;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 50; g.shadowOffsetY = 18;
  g.beginPath(); g.roundRect(ax, ay, aw, ah, 44); g.fillStyle = '#000'; g.fill();
  g.restore();
  if (art) {
    g.save(); g.beginPath(); g.roundRect(ax, ay, aw, ah, 44); g.clip();
    const sc = Math.min(1, Math.max(aw / art.naturalWidth, ah / art.naturalHeight));
    const dw = art.naturalWidth * sc, dh = art.naturalHeight * sc;
    g.drawImage(art, ax + (aw - dw) / 2, ay + (ah - dh) / 2, dw, dh);
    if (!hasArt) {
      const fade = g.createLinearGradient(0, ay + ah - 300, 0, ay + ah);
      fade.addColorStop(0, 'rgba(11,16,32,0)'); fade.addColorStop(1, 'rgba(11,16,32,0.85)');
      g.fillStyle = fade; g.fillRect(ax, ay + ah - 300, aw, 300);
    }
    g.restore();
  }
  // Class artwork already shows the style's name; a studio photo gets it written on.
  if (fav && !hasArt) {
    g.fillStyle = '#fff'; g.font = `700 34px ${BODY}`;
    g.fillText('MY STYLE', ax + 44, ay + ah - 92);
    g.font = `900 64px ${HEAD}`; fit(g, fav.style.toUpperCase(), aw - 88, 64, HEAD, 900);
    g.fillText(fav.style.toUpperCase(), ax + 44, ay + ah - 30);
  }

  // The big number.
  const n = String(r.classes);
  g.fillStyle = ORANGE; g.font = `900 220px ${HEAD}`;
  g.fillText(n, 112, 1470);
  const nw = g.measureText(n).width;
  g.fillStyle = '#fff'; g.font = `900 64px ${HEAD}`;
  g.fillText(r.classes === 1 ? 'CLASS' : 'CLASSES', 140 + nw, 1395);
  g.fillStyle = '#c7cbe0'; g.font = `600 36px ${BODY}`;
  g.fillText(r.top_percent && r.top_percent <= 50 ? `Top ${r.top_percent}% of Drop dancers` : `danced at Drop in ${r.year}`, 144 + nw, 1452);

  // Three tiles.
  const tiles: [string, string][] = [
    ['STYLES TRIED', String(r.styles.length)],
    ['FAVE INSTRUCTOR', r.instructor?.name.split(' ')[0] ?? '—'],
    [r.longest_streak_weeks > 1 ? 'WEEK STREAK' : 'FAVE DAY', r.longest_streak_weeks > 1 ? String(r.longest_streak_weeks) : (r.favourite_day ?? '—')],
  ];
  const tw = 264, th = 180, ty = 1530;
  tiles.forEach(([label, value], i) => {
    const tx = 120 + i * (tw + 24);
    g.fillStyle = i === 1 ? BLUE : 'rgba(255,255,255,0.08)';
    g.beginPath(); g.roundRect(tx, ty, tw, th, 32); g.fill();
    g.fillStyle = i === 1 ? '#fff' : ORANGE; g.font = `800 24px ${BODY}`; g.fillText(label, tx + 28, ty + 52);
    g.fillStyle = '#fff'; fit(g, value, tw - 56, 64, HEAD, 900); g.fillText(value, tx + 28, ty + 140);
  });

  const logo = await loadImg('/brand/drop-logo-white.svg');
  if (logo) { const lw = 170; g.drawImage(logo, 120, 1790, lw, lw * (logo.naturalHeight / logo.naturalWidth)); }
  g.fillStyle = '#c7cbe0'; g.font = `600 32px ${BODY}`; g.textAlign = 'right';
  g.fillText('dropstudios.ie', W - 120, 1832); g.textAlign = 'left';

  return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the image'))), 'image/png'));
}

/** Shrink the font until the text fits. */
function fit(g: CanvasRenderingContext2D, text: string, max: number, size: number, family: string, weight: number) {
  g.font = `${weight} ${size}px ${family}`;
  while (g.measureText(text).width > max && size > 24) { size -= 4; g.font = `${weight} ${size}px ${family}`; }
}

/** Share the image with the phone's share sheet (Instagram, WhatsApp…), or download it. */
export async function shareYearReview(blob: Blob, year: number, ext = 'png'): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], `my-${year}-at-drop.${ext}`, { type: blob.type || 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: `My ${year} at Drop`, text: `My ${year} at Drop Studios 💃 dropstudios.ie` }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  saveBlob(blob, file.name);
  return 'saved';
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
