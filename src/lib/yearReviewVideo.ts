// "Your Drop 2026" in motion: a cartoon dancer with the member's own photo as the head,
// dancing to a 120 bpm beat while their achievements pop in. Drawn on a 1080×1920 canvas,
// so the same frames play in the app and can be recorded as a video to share.
import type { YearReview } from './yearReview';
import { drawCartoonHead, shade, skinColour, type CartoonTraits } from './cartoonAvatar';

export const VIDEO_W = 1080, VIDEO_H = 1920, VIDEO_SECONDS = 12;
const BEAT = 0.5; // 120 bpm
const ORANGE = '#ff7a00', BLUE = '#1f43e6', INK = '#0b1020', YELLOW = '#ffd23f';
const HEAD = '"Archivo Variable", Archivo, "Inter Variable", sans-serif', BODY = '"Inter Variable", Inter, sans-serif';

/** cartoon: features drawn as a cartoon head (made from their photo); else the photo itself, else their initial. */
export interface VideoAssets { cartoon: CartoonTraits | null; head: HTMLImageElement | null; initial: string; logo: HTMLImageElement | null; rank?: number | null }
/** The year's top 10 get the gold edition. */
const isPremium = (a: VideoAssets) => Boolean(a.rank && a.rank <= 10);

const loadImg = async (src: string | null | undefined) => {
  if (!src) return null;
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src;
  await img.decode().catch(() => null);
  return img.naturalWidth ? img : null;
};

export async function loadVideoAssets(photo: string | null, name: string, cartoon: CartoonTraits | null = null): Promise<VideoAssets> {
  await Promise.all([`900 200px ${HEAD}`, `800 44px ${BODY}`, `900 60px ${HEAD}`].map((f) => document.fonts.load(f).catch(() => null)));
  await document.fonts.ready;
  const [head, logo] = await Promise.all([cartoon ? null : loadImg(photo), loadImg('/brand/drop-logo-white.svg')]);
  return { cartoon, head, logo, initial: (name.trim()[0] ?? '?').toUpperCase() };
}

// ---------- the dancer ----------
type Limb = [number, number]; // upper and lower segment angles, degrees from hanging straight down, + = outwards
interface Pose { bounce: number; lean: number; shift: number; armL: Limb; armR: Limb; legL: Limb; legR: Limb; head: number }
const P = (o: Partial<Pose>): Pose => ({ bounce: 0, lean: 0, shift: 0, armL: [25, 60], armR: [25, 60], legL: [6, 0], legR: [6, 0], head: 0, ...o });

/** Each move is two poses swapped on every beat; a new move every 4 beats. */
const MOVES: Pose[][] = [
  [P({ armL: [35, 120], armR: [35, 120], head: -5 }), P({ bounce: 30, armL: [25, 150], armR: [25, 150], legL: [12, -14], legR: [12, -14], head: 5 })],          // groove
  [P({ armL: [150, 175], armR: [150, 175], bounce: 12 }), P({ armL: [168, 200], armR: [168, 200], bounce: -14, head: 7 })],                                     // raise the roof
  [P({ lean: -9, shift: -36, armL: [150, 170], armR: [30, -10], legR: [16, -12], head: -9 }), P({ lean: 9, shift: 36, armL: [30, -10], armR: [150, 170], legL: [16, -12], head: 9 })], // sway
  [P({ armR: [150, 150], armL: [40, -60], lean: 6, head: 7 }), P({ armR: [30, -25], armL: [40, -60], lean: -4, bounce: 26, legL: [14, -16], legR: [14, -16], head: -6 })],       // disco point
  [P({ armL: [35, -75], armR: [35, -75], bounce: 22, legL: [12, -14], legR: [12, -14] }), P({ armL: [100, 140], armR: [100, 140] })],                            // clap
  [P({ legR: [70, 30], armL: [120, 160], armR: [40, 10], lean: -5 }), P({ legL: [70, 30], armR: [120, 160], armL: [40, 10], lean: 5 })],                        // kicks
];
const JUMP = P({ bounce: -150, armL: [168, 182], armR: [168, 182], legL: [22, -34], legR: [22, -34], head: 0 });

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpLimb = (a: Limb, b: Limb, u: number): Limb => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
const mix = (a: Pose, b: Pose, u: number): Pose => ({
  bounce: lerp(a.bounce, b.bounce, u), lean: lerp(a.lean, b.lean, u), shift: lerp(a.shift, b.shift, u), head: lerp(a.head, b.head, u),
  armL: lerpLimb(a.armL, b.armL, u), armR: lerpLimb(a.armR, b.armR, u), legL: lerpLimb(a.legL, b.legL, u), legR: lerpLimb(a.legR, b.legR, u),
});
const easeOutBack = (u: number) => { const c = 1.7; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };
const clamp01 = (u: number) => Math.max(0, Math.min(1, u));

function poseAt(t: number): Pose {
  const beat = t / BEAT;
  const n = Math.floor(beat);
  const at = (k: number) => { const m = MOVES[Math.floor(Math.max(0, k) / 4) % MOVES.length]!; return m[((k % 2) + 2) % 2]!; };
  let p = mix(at(n - 1), at(n), easeOutBack(clamp01((beat - n) * 2.4)));
  // The big finish: a jump at 9.5s.
  const j = t - 9.5;
  if (j > -0.25 && j < 0.9) p = mix(p, JUMP, j < 0 ? (j + 0.25) / 0.25 : Math.sin(Math.min(1, j / 0.9) * Math.PI) ** 0.6);
  return p;
}

export function drawDancer(g: CanvasRenderingContext2D, t: number, a: VideoAssets) {
  const p = poseAt(t);
  const enter = t < 1.1 ? (1 - easeOutBack(clamp01(t / 1.1))) * 900 : 0;
  const pulse = Math.exp(-((t / BEAT) % 1) * 7); // a little squash on every beat
  const S = 0.9;
  const gold = isPremium(a);
  const SHIRT = gold ? '#ffc83d' : ORANGE, SLEEVE = gold ? '#e0a526' : '#e06400', LEGS = gold ? '#15151b' : BLUE;
  g.save();
  g.translate(540 + p.shift, 1530 + p.bounce + enter);
  g.scale(S * (1 + pulse * 0.015), S * (1 - pulse * 0.025));
  // floor shadow (stays on the floor when jumping)
  g.save(); g.translate(0, (-p.bounce - enter) / S + 400); g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.ellipse(0, 0, 220 - Math.min(120, Math.max(0, -p.bounce)), 34, 0, 0, Math.PI * 2); g.fill(); g.restore();

  const seg = (x: number, y: number, ang: number, len: number, side: number) => {
    const r = (ang * Math.PI) / 180;
    return [x + side * Math.sin(r) * len, y + Math.cos(r) * len] as const;
  };
  const limb = (pts: (readonly [number, number])[], width: number, color: string) => {
    g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(pts[0]![0], pts[0]![1]); for (const q of pts.slice(1)) g.lineTo(q[0], q[1]); g.stroke();
  };
  // legs
  for (const side of [-1, 1]) {
    const [u, l] = side < 0 ? p.legL : p.legR;
    const hip = [side * 52, 0] as const;
    const knee = seg(hip[0], hip[1], u, 175, side);
    const foot = seg(knee[0], knee[1], u + l, 170, side);
    limb([hip, knee, foot], 62, LEGS); // brand-blue trousers stand out on the dark stage
    if (gold) limb([[hip[0] + side * 22, hip[1]], [knee[0] + side * 22, knee[1]], [foot[0] + side * 20, foot[1] - 10]], 8, '#ffc83d'); // gold side stripe
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(foot[0] + side * 26, foot[1] + 14, 56, 28, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = gold ? '#ffc83d' : ORANGE; g.fillRect(foot[0] + side * 26 - 30, foot[1] + 8, 60, 9);
  }
  // torso (leans from the hips)
  g.save(); g.rotate((p.lean * Math.PI) / 180);
  const neckY = -265;
  if (a.cartoon) { // long hair hangs behind the body
    g.save(); g.translate(0, neckY - 126); g.rotate((p.head * Math.PI) / 180); g.scale(1.12, 1.12); drawCartoonHead(g, a.cartoon, t, pulse, p.lean / 9, 'back', gold); g.restore();
  }
  if (a.cartoon) { const sk = skinColour(a.cartoon); g.fillStyle = sk; g.fillRect(-34, neckY - 60, 68, 80); g.fillStyle = shade(sk, -0.2); g.fillRect(-34, neckY - 6, 68, 14); }
  g.fillStyle = SHIRT;
  g.beginPath();
  g.moveTo(-118, neckY + 30); g.quadraticCurveTo(0, neckY - 6, 118, neckY + 30);
  g.lineTo(78, 20); g.quadraticCurveTo(0, 40, -78, 20); g.closePath(); g.fill();
  if (gold) { // a team jersey with their rank
    g.strokeStyle = '#15151b'; g.lineWidth = 10; g.beginPath(); g.moveTo(-60, neckY + 8); g.quadraticCurveTo(0, neckY + 50, 60, neckY + 8); g.stroke();
    g.fillStyle = '#15151b'; g.font = `900 44px ${HEAD}`; g.textAlign = 'center'; g.fillText('DROP', 0, neckY + 112);
    g.font = `900 110px ${HEAD}`; g.fillText(`#${a.rank}`, 0, neckY + 222);
  } else { g.fillStyle = '#fff'; g.font = `900 58px ${HEAD}`; g.textAlign = 'center'; g.fillText('DROP', 0, neckY + 150); }
  // arms
  for (const side of [-1, 1]) {
    const [u, l] = side < 0 ? p.armL : p.armR;
    const sh = [side * 102, neckY + 46] as const;
    const el = seg(sh[0], sh[1], u, 150, side);
    const hand = seg(el[0], el[1], u + l, 140, side);
    limb([sh, el, hand], 52, SLEEVE); // long sleeves, a shade darker than the shirt
    g.fillStyle = '#fff'; g.beginPath(); g.arc(hand[0], hand[1], 34, 0, Math.PI * 2); g.fill(); // cartoon gloves
    g.strokeStyle = 'rgba(11,16,32,0.25)'; g.lineWidth = 4; g.stroke();
  }
  if (a.cartoon) {
    // cartoon head inspired by their photo
    g.save(); g.translate(0, neckY - 126); g.rotate((p.head * Math.PI) / 180); g.scale(1.12, 1.12);
    drawCartoonHead(g, a.cartoon, t, pulse, p.lean / 9, 'front', gold);
    g.restore(); g.restore(); g.restore();
    return;
  }
  // head: the member's photo in an orange ring
  const R = 150;
  g.save(); g.translate(0, neckY - R + 26); g.rotate((p.head * Math.PI) / 180);
  g.fillStyle = ORANGE; g.beginPath(); g.arc(0, 0, R + 12, 0, Math.PI * 2); g.fill();
  g.save(); g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.clip();
  if (a.head) {
    // never above the photo's own pixels: a 512px photo fills a 300px circle
    const side = Math.min(a.head.naturalWidth, a.head.naturalHeight);
    g.drawImage(a.head, (a.head.naturalWidth - side) / 2, (a.head.naturalHeight - side) / 2, side, side, -R, -R, R * 2, R * 2);
  } else {
    g.fillStyle = BLUE; g.fillRect(-R, -R, R * 2, R * 2);
    g.fillStyle = '#fff'; g.font = `900 160px ${HEAD}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a.initial, 0, 8); g.textBaseline = 'alphabetic';
  }
  g.restore(); g.restore(); g.restore(); g.restore();
}

// ---------- background, confetti, stickers ----------
const rand = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; };
const CONF_COLORS = [ORANGE, BLUE, '#ffffff', YELLOW, '#ff4fa3'];
interface Burst { t: number; x: number; y: number; n: number; power: number }

function drawBackground(g: CanvasRenderingContext2D, t: number) {
  const pulse = Math.exp(-((t / BEAT) % 1) * 5);
  g.fillStyle = INK; g.fillRect(0, 0, VIDEO_W, VIDEO_H);
  // moving diagonal stripes, like Drop's class art
  g.save(); g.globalAlpha = 0.07; g.fillStyle = ORANGE;
  const off = (t * 60) % 240;
  for (let x = -VIDEO_H; x < VIDEO_W + VIDEO_H; x += 240) { g.beginPath(); g.moveTo(x + off, 0); g.lineTo(x + off + 110, 0); g.lineTo(x + off + 110 - VIDEO_H, VIDEO_H); g.lineTo(x + off - VIDEO_H, VIDEO_H); g.fill(); }
  g.restore();
  const glow = (x: number, y: number, rad: number, col: string, alpha: number) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, col.replace('A', String(alpha))); gr.addColorStop(1, 'rgba(11,16,32,0)');
    g.fillStyle = gr; g.fillRect(0, 0, VIDEO_W, VIDEO_H);
  };
  glow(VIDEO_W + 40, 160, 700, 'rgba(31,67,230,A)', 0.45 + pulse * 0.2);
  glow(-60, VIDEO_H - 300, 700, 'rgba(255,122,0,A)', 0.3 + pulse * 0.2);
  // two spotlights sweeping onto the dancer
  for (const [x0, ph] of [[180, 0], [900, Math.PI]] as const) {
    const sway = Math.sin(t * 1.3 + ph) * 220;
    const gr = g.createLinearGradient(x0, 0, 540 + sway, 1850);
    gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x0 - 30, 0); g.lineTo(x0 + 30, 0); g.lineTo(540 + sway + 260, 1880); g.lineTo(540 + sway - 260, 1880); g.closePath(); g.fill();
  }
  // stage floor
  const fl = g.createRadialGradient(540, 1850, 0, 540, 1850, 520); fl.addColorStop(0, `rgba(255,122,0,${0.28 + pulse * 0.2})`); fl.addColorStop(1, 'rgba(255,122,0,0)');
  g.fillStyle = fl; g.fillRect(0, 1500, VIDEO_W, 420);
}

function drawConfetti(g: CanvasRenderingContext2D, t: number, bursts: Burst[]) {
  for (const b of bursts) {
    const dt = t - b.t;
    if (dt < 0 || dt > 3) continue;
    const r = rand(Math.floor(b.t * 1000) + 7);
    for (let i = 0; i < b.n; i++) {
      const ang = r() * Math.PI * 2, sp = (0.4 + r() * 0.8) * b.power;
      const x = b.x + Math.cos(ang) * sp * dt, y = b.y + Math.sin(ang) * sp * dt - 300 * dt + 900 * dt * dt;
      const spin = (r() - 0.5) * 20;
      g.save(); g.globalAlpha = Math.max(0, 1 - dt / 3); g.translate(x, y); g.rotate(spin * dt);
      g.fillStyle = CONF_COLORS[i % CONF_COLORS.length]!; g.fillRect(-9, -5, 18, 10); g.restore();
    }
  }
}

/** Springy pop: 0 before t0, overshoots, settles at 1. */
const pop = (t: number, t0: number) => { const x = t - t0; return x <= 0 ? 0 : 1 - Math.exp(-6 * x) * Math.cos(13 * x); };

interface Sticker { t: number; text: string; bg: string; fg: string; side: -1 | 1; y: number }

function fitFont(g: CanvasRenderingContext2D, text: string, max: number, size: number, weight: number, family: string) {
  g.font = `${weight} ${size}px ${family}`;
  while (g.measureText(text).width > max && size > 26) { size -= 2; g.font = `${weight} ${size}px ${family}`; }
  return size;
}

function stickersFor(r: YearReview): Sticker[] {
  const items: [string, string, string][] = [];
  if (r.top_percent && r.top_percent <= 50) items.push([`TOP ${r.top_percent}% OF DROP DANCERS`, YELLOW, INK]);
  if (r.styles.length > 1) items.push([`${r.styles.length} STYLES TRIED`, '#ffffff', INK]);
  if (r.styles[0]) items.push([`FAVE STYLE: ${r.styles[0].style.toUpperCase()}`, ORANGE, INK]);
  if (r.instructor) items.push([`FAVE INSTRUCTOR: ${r.instructor.name.split(' ')[0]!.toUpperCase()}`, BLUE, '#ffffff']);
  if (r.longest_streak_weeks > 1) items.push([`${r.longest_streak_weeks}-WEEK STREAK`, '#ff4fa3', '#ffffff']);
  else if (r.busiest_month && r.classes > 1) items.push([`BUSIEST MONTH: ${['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][r.busiest_month.month - 1]}`, '#ff4fa3', '#ffffff']);
  return items.slice(0, 5).map(([text, bg, fg], i) => ({ t: 3 + i * 1.25, text, bg, fg, side: i % 2 === 0 ? -1 : 1, y: 585 + i * 90 })); // all above the dancer's head
}

export function makeTimeline(r: YearReview) {
  const stickers = stickersFor(r);
  const bursts: Burst[] = [
    { t: 1.1, x: 540, y: 380, n: 50, power: 900 },
    ...stickers.map((s) => ({ t: s.t, x: s.side < 0 ? 300 : 780, y: s.y, n: 26, power: 600 })),
    { t: 9.5, x: 540, y: 1150, n: 140, power: 1400 },
  ];
  return { stickers, bursts };
}

/** Draws the frame at time t (seconds). */
export function drawFrame(g: CanvasRenderingContext2D, t: number, r: YearReview, a: VideoAssets, tl = makeTimeline(r)) {
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  drawBackground(g, t);

  // header
  const h = pop(t, 0.2);
  if (a.logo) { const lw = 190; g.save(); g.globalAlpha = clamp01(h); g.drawImage(a.logo, 70, 74, lw, lw * (a.logo.naturalHeight / a.logo.naturalWidth)); g.restore(); }
  g.save(); g.globalAlpha = clamp01(h); g.fillStyle = '#c7cbe0'; g.font = `700 34px ${BODY}`; g.textAlign = 'right'; g.fillText('dropstudios.ie', VIDEO_W - 70, 112); g.restore();
  g.save(); g.translate(540, 220); g.scale(h, h); g.fillStyle = ORANGE; g.font = `900 64px ${HEAD}`; g.textAlign = 'center';
  g.fillText(`MY ${r.year} AT DROP`, 0, 0); g.restore();

  // the class counter, counting up
  const c = pop(t, 1.0);
  if (c > 0) {
    const n = Math.round(r.classes * (1 - (1 - clamp01((t - 1.0) / 1.6)) ** 3));
    const beat = Math.exp(-((t / BEAT) % 1) * 8) * (t > 2.6 ? 0.04 : 0);
    g.save(); g.translate(540, 430); g.scale(c * (1 + beat), c * (1 + beat)); g.rotate(-0.04);
    g.fillStyle = '#fff'; g.font = `900 230px ${HEAD}`; g.textAlign = 'center';
    g.fillStyle = 'rgba(31,67,230,0.9)'; g.fillText(String(n), 10, 10);
    g.fillStyle = ORANGE; g.fillText(String(n), 0, 0);
    g.fillStyle = '#fff'; g.font = `900 52px ${HEAD}`; g.fillText(r.classes === 1 ? 'CLASS DANCED' : 'CLASSES DANCED', 0, 70);
    g.restore();
  }

  drawDancer(g, t, a);

  // stickers pop in one by one, tilted, alternating sides
  for (const s of tl.stickers) {
    const k = pop(t, s.t);
    if (k <= 0) continue;
    const size = fitFont(g, s.text, 560, 40, 900, HEAD);
    const tw = g.measureText(s.text).width, w = tw + 64, hgt = size + 46;
    const x = s.side < 0 ? 60 + w / 2 : VIDEO_W - 60 - w / 2;
    const wob = Math.sin(t * 4 + s.y) * 0.02;
    g.save(); g.translate(x, s.y); g.rotate(s.side * -0.05 + wob); g.scale(k, k);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.roundRect(-w / 2 + 8, -hgt / 2 + 10, w, hgt, hgt / 2); g.fill();
    g.fillStyle = s.bg; g.beginPath(); g.roundRect(-w / 2, -hgt / 2, w, hgt, hgt / 2); g.fill();
    g.fillStyle = s.fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.text, 0, 3);
    g.restore();
  }
  g.textBaseline = 'alphabetic';
  drawConfetti(g, t, tl.bursts);

  // fade out at the very end so the loop restarts smoothly
  if (t > VIDEO_SECONDS - 0.4) { g.fillStyle = `rgba(11,16,32,${clamp01((t - (VIDEO_SECONDS - 0.4)) / 0.4)})`; g.fillRect(0, 0, VIDEO_W, VIDEO_H); }
}

/** Records the animation in real time (12 s) as a video the phone can share: MP4 where the browser can, else WebM. */
export async function recordYearVideo(r: YearReview, a: VideoAssets, onProgress?: (p: number) => void): Promise<{ blob: Blob; ext: string }> {
  const c = document.createElement('canvas'); c.width = VIDEO_W; c.height = VIDEO_H;
  const g = c.getContext('2d')!;
  const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const type = types.find((x) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(x));
  if (!type) throw new Error('This phone can’t make videos. Share the image instead.');
  const tl = makeTimeline(r);
  drawFrame(g, 0, r, a, tl);
  const stream = c.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>((res) => { rec.onstop = () => res(); });
  rec.start(250);
  const start = performance.now();
  await new Promise<void>((res) => {
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      drawFrame(g, Math.min(t, VIDEO_SECONDS), r, a, tl);
      onProgress?.(Math.min(1, t / VIDEO_SECONDS));
      if (t < VIDEO_SECONDS) requestAnimationFrame(tick); else res();
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await done;
  stream.getTracks().forEach((tr) => tr.stop());
  const mime = type.split(';')[0]!;
  return { blob: new Blob(chunks, { type: mime }), ext: mime === 'video/mp4' ? 'mp4' : 'webm' };
}
