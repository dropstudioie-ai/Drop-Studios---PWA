// A cartoon head inspired by a member's profile photo. Claude picks the features once
// (supabase/functions/year-avatar, keep OPTIONS there in sync); this draws them, animated.
import { supabase } from './supabase';

export interface CartoonTraits {
  skin: string; hair_colour: string; hair_style: string; head_covering: string; covering_colour: string;
  facial_hair: string; glasses: string; eye_colour: string; earrings: boolean; freckles: boolean;
  // face details (faces made before these were added don't have them)
  face_shape?: string; fringe?: string; brows?: string; nose?: string; lips?: string; lip_colour?: string;
}

/** The member's cartoon features, made from their photo the first time (null when there's no photo or no clear face). */
export async function fetchCartoon(userId?: string): Promise<CartoonTraits | null> {
  const { data, error } = await supabase.functions.invoke('year-avatar', { body: userId ? { user_id: userId } : {} });
  if (error) return null;
  return (data as { traits?: CartoonTraits | null })?.traits ?? null;
}

const SKIN: Record<string, string> = { porcelain: '#fbe3d6', fair: '#f6d2bd', light: '#eebf9f', medium: '#d9a07a', olive: '#c69467', tan: '#b97d55', brown: '#915a3a', dark: '#6b3f27', deep: '#4a2a1a' };
const HAIR: Record<string, string> = { black: '#1b1612', dark_brown: '#3b2417', brown: '#5e3a22', light_brown: '#8a5f3c', auburn: '#8e3a1e', ginger: '#c8642a', blonde: '#e2b866', platinum: '#efe3c2', grey: '#9a9a9a', white: '#ececec', pink: '#ff7eb6', blue: '#3d7bff', purple: '#8a4fd8', green: '#2fbf71', red: '#d7263d' };
const EYES: Record<string, string> = { dark_brown: '#2b1a10', brown: '#5a3620', hazel: '#8a6a2f', green: '#3f8a4f', blue: '#3b78c4', grey: '#7d8a96' };
const COVER: Record<string, string> = { black: '#1d1d22', white: '#f4f4f4', grey: '#8d8f99', red: '#d7263d', orange: '#ff7a00', yellow: '#ffd23f', green: '#2fbf71', blue: '#1f43e6', navy: '#1c2440', purple: '#8a4fd8', pink: '#ff7eb6', brown: '#6b4428', beige: '#d9c3a0' };

/** Mixes a colour towards black (f < 0) or white (f > 0). */
export function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f);
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

export const skinColour = (t: CartoonTraits) => SKIN[t.skin] ?? SKIN.medium!;

/** Face half-width and half-height for each face shape. */
const FACE: Record<string, [number, number]> = { round: [126, 124], oval: [118, 132], long: [108, 144], square: [124, 128], heart: [122, 132] };
const LIP: Record<string, string> = { pink: '#e2557f', red: '#c8102e', berry: '#8e2350' };

/** Traces the outline of the face in its shape. */
function facePath(g: CanvasRenderingContext2D, shape: string | undefined, FX: number, FY: number) {
  g.beginPath();
  if (shape === 'square') g.roundRect(-FX, -FY, FX * 2, FY * 2, [FX * 0.95, FX * 0.95, FX * 0.5, FX * 0.5]);
  else if (shape === 'heart') {
    const top = -FY * 0.1;
    g.ellipse(0, top, FX, FY * 0.9, 0, 0, Math.PI, true);
    g.bezierCurveTo(-FX, FY * 0.4, -FX * 0.5, FY, 0, FY);
    g.bezierCurveTo(FX * 0.5, FY, FX, FY * 0.4, FX, top);
  } else g.ellipse(0, 0, FX, FY, 0, 0, Math.PI * 2);
}

/**
 * Draws the head centred on (0, 0), about 300px wide (420px with an afro).
 * t is the time in seconds, beat 0–1 (1 right on the beat) to make the mouth and brows move, sway −1…1 swings long hair.
 * layer 'back' draws only the hair that hangs behind the body, 'front' everything else.
 */
export function drawCartoonHead(g: CanvasRenderingContext2D, tr: CartoonTraits, t: number, beat: number, sway: number, layer: 'back' | 'front' | 'all' = 'all') {
  const skin = skinColour(tr);
  const [FX, FY] = FACE[tr.face_shape ?? 'oval'] ?? FACE.oval!;
  const hair = HAIR[tr.hair_colour] ?? HAIR.dark_brown!;
  const hairDark = shade(hair, -0.3);
  const covered = tr.head_covering !== 'none';
  const scarf = tr.head_covering === 'headscarf';
  const cover = COVER[tr.covering_colour] ?? COVER.black!;
  const style = tr.hair_style;
  const lw = (w: number) => { g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; };
  const ell = (x: number, y: number, rx: number, ry: number, fill: string) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill(); };

  // ---- hair behind the head ----
  if (!scarf && layer !== 'front') {
    g.fillStyle = hair;
    if (style === 'afro') {
      for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; ell(Math.cos(a) * 185, -40 + Math.sin(a) * 175, 52, 52, hair); }
      ell(0, -40, 190, 180, hair);
    } else if (style === 'long_curly') {
      for (let y = -120; y <= 210; y += 55) for (const s of [-1, 1]) for (let k = 0; k < 3; k++) ell(s * (95 + k * 32) + sway * (y + 120) * 0.06, y + k * 10, 44, 44, k === 2 ? hairDark : hair);
      ell(0, -40, 170, 160, hair);
    } else if (style === 'long_straight' || style === 'long_wavy') {
      const wav = style === 'long_wavy';
      g.beginPath(); g.moveTo(-150, -60);
      for (let y = -60; y <= 220; y += 20) g.lineTo(-150 - (wav ? Math.sin(y / 22 + t * 3) * 10 : 0) + sway * (y + 60) * 0.08, y);
      g.quadraticCurveTo(-150 + sway * 22, 250, -110 + sway * 22, 250); g.lineTo(110 + sway * 22, 250); g.quadraticCurveTo(150 + sway * 22, 250, 150 + sway * 22, 220);
      for (let y = 220; y >= -60; y -= 20) g.lineTo(150 + (wav ? Math.sin(y / 22 + t * 3) * 10 : 0) + sway * (y + 60) * 0.08, y);
      g.closePath(); g.fill(); ell(0, -50, 155, 140, hair);
    } else if (style === 'bob') {
      g.beginPath(); g.moveTo(-160, -40); g.lineTo(-158 + sway * 8, 80); g.quadraticCurveTo(0, 100, 158 + sway * 8, 80); g.lineTo(160, -40); g.closePath(); g.fill();
      ell(0, -50, 162, 142, hair);
    } else if (style === 'locs' || style === 'braids') {
      const n = style === 'locs' ? 12 : 16, w = style === 'locs' ? 26 : 18;
      for (let i = 0; i < n; i++) {
        const x0 = -135 + (270 * i) / (n - 1), len = 190 + (i % 3) * 25;
        const x1 = x0 * 1.15 + sway * 40, y1 = -20 + len;
        g.strokeStyle = i % 2 ? hair : hairDark; lw(w);
        g.beginPath(); g.moveTo(x0, -110); g.quadraticCurveTo(x0 * 1.25, 40, x1, y1); g.stroke();
        if (style === 'braids') { g.strokeStyle = shade(hair, 0.2); lw(3); for (let k = 0; k < 8; k++) { const q = k / 8, x = x0 + (x1 - x0) * q * q, y = -100 + (y1 + 100) * q; g.beginPath(); g.moveTo(x - 6, y - 4); g.lineTo(x + 6, y + 4); g.stroke(); } }
      }
      ell(0, -55, 150, 128, hair);
    } else if (style === 'ponytail') {
      // swings out to the side, tied with an orange band
      g.save(); g.translate(112, -96); g.rotate(-0.35 + sway * 0.35 + Math.sin(t * Math.PI * 2) * 0.12);
      g.beginPath(); g.moveTo(-26, -10); g.bezierCurveTo(90, -10, 130, 150, 70, 250); g.bezierCurveTo(60, 170, 0, 90, -26, 30); g.closePath(); g.fill();
      g.strokeStyle = hairDark; lw(4); g.beginPath(); g.moveTo(0, 10); g.bezierCurveTo(60, 30, 80, 120, 66, 200); g.stroke();
      g.fillStyle = '#ff7a00'; g.beginPath(); g.roundRect(-8, -18, 30, 44, 10); g.fill();
      g.restore();
    } else if (style === 'bun' && !covered) {
      ell(0, -175, 62, 56, hair); ell(-18, -188, 22, 16, shade(hair, 0.15));
    }
  }

  if (layer === 'back') return;
  // ---- ears ----
  for (const s of [-1, 1]) {
    ell(s * (FX - 2), 12, 24, 32, skin); ell(s * (FX + 2), 14, 10, 16, shade(skin, -0.18));
    if (tr.earrings) { g.strokeStyle = '#ffd23f'; lw(6); g.beginPath(); g.arc(s * (FX + 4), 52, 11, 0, Math.PI * 2); g.stroke(); }
  }
  // ---- face ----
  facePath(g, tr.face_shape, FX, FY); g.fillStyle = skin; g.fill();
  g.strokeStyle = shade(skin, -0.25); lw(5); g.stroke();
  // cheeks
  g.globalAlpha = 0.28; ell(-68, 42, 24, 15, '#ff6b81'); ell(68, 42, 24, 15, '#ff6b81'); g.globalAlpha = 1;
  if (tr.freckles) { g.fillStyle = shade(skin, -0.35); for (const [x, y] of [[-78, 22], [-64, 30], [-84, 36], [-56, 18], [78, 22], [64, 30], [84, 36], [56, 18]]) { g.beginPath(); g.arc(x!, y!, 3.2, 0, Math.PI * 2); g.fill(); } }

  // ---- facial hair under the mouth ----
  const fh = tr.facial_hair;
  if (fh === 'beard') {
    g.fillStyle = hair; g.beginPath();
    g.moveTo(-FX + 2, -6); g.quadraticCurveTo(-FX + 8, 110, 0, FY + 26); g.quadraticCurveTo(FX - 8, 110, FX - 2, -6);
    g.quadraticCurveTo(FX - 18, 60, 60, 68); g.quadraticCurveTo(0, 50, -60, 68); g.quadraticCurveTo(-FX + 18, 60, -FX + 2, -6); g.fill();
  } else if (fh === 'stubble') {
    g.save(); facePath(g, tr.face_shape, FX, FY); g.clip();
    g.globalAlpha = 0.28; g.fillStyle = hair; g.beginPath(); g.ellipse(0, 92, 112, 72, 0, 0, Math.PI * 2); g.fill(); g.restore();
  } else if (fh === 'goatee') {
    g.fillStyle = hair; g.beginPath(); g.moveTo(-30, 92); g.quadraticCurveTo(0, 150, 30, 92); g.quadraticCurveTo(0, 104, -30, 92); g.fill();
  }

  // ---- mouth: a big smile that opens on the beat ----
  const open = 10 + beat * 22;
  g.fillStyle = '#5a1020'; g.beginPath();
  g.moveTo(-40, 56); g.quadraticCurveTo(0, 64, 40, 56); g.quadraticCurveTo(34, 70 + open, 0, 72 + open); g.quadraticCurveTo(-34, 70 + open, -40, 56); g.fill();
  g.save(); g.clip();
  ell(0, 50, 40, 14, '#fff'); // teeth
  ell(0, 82 + open, 22, 14, '#ff7a8a'); // tongue
  g.restore();
  // lips: fuller lips are drawn thicker, in their lipstick colour if they wear one
  const lipW = tr.lips === 'full' ? 11 : tr.lips === 'thin' ? 4 : 7;
  const lipC = LIP[tr.lip_colour ?? ''] ?? shade(skin, tr.lips === 'thin' ? -0.45 : -0.3);
  g.strokeStyle = lipC; lw(lipW);
  g.beginPath(); g.moveTo(-40, 56); g.quadraticCurveTo(-20, 50 - lipW * 0.4, 0, 56); g.quadraticCurveTo(20, 50 - lipW * 0.4, 40, 56); g.stroke();
  g.beginPath(); g.moveTo(-40, 56); g.quadraticCurveTo(-34, 70 + open, 0, 72 + open); g.quadraticCurveTo(34, 70 + open, 40, 56); g.stroke();
  if (fh === 'moustache' || fh === 'beard' || fh === 'goatee') {
    g.fillStyle = hair; g.beginPath(); g.moveTo(0, 40);
    g.bezierCurveTo(-24, 28, -54, 36, -56, 54); g.quadraticCurveTo(-30, 46, 0, 52); g.quadraticCurveTo(30, 46, 56, 54); g.bezierCurveTo(54, 36, 24, 28, 0, 40); g.fill();
  }
  // nose
  const nw = tr.nose === 'wide' ? 18 : tr.nose === 'medium' ? 12 : 8;
  g.strokeStyle = shade(skin, -0.3); lw(5); g.beginPath(); g.moveTo(-nw, 24); g.quadraticCurveTo(0, 32 + nw * 0.25, nw, 24); g.stroke();
  if (tr.nose === 'medium' || tr.nose === 'wide') { lw(4); for (const sx of [-1, 1]) { g.beginPath(); g.arc(sx * (nw + 2), 20, 6, Math.PI * (sx < 0 ? 0.6 : -0.6), Math.PI * (sx < 0 ? 1.4 : 0.4), sx > 0); g.stroke(); } }

  // ---- eyes (they blink every few seconds and glance with the dance) ----
  const blinkPhase = (t + 0.7) % 3.1;
  const lid = blinkPhase < 0.14 ? 0.12 : 1;
  const look = Math.sin(t * 1.3) * 5;
  for (const s of [-1, 1]) {
    const x = s * 44, y = -6;
    ell(x, y, 22, 27 * lid, '#fff');
    if (lid > 0.5) {
      ell(x + look, y + 3, 14, 15, EYES[tr.eye_colour] ?? EYES.brown!);
      ell(x + look, y + 3, 7, 7.5, '#0b0b10');
      ell(x + look + 5, y - 3, 4, 4, '#fff');
    }
    g.strokeStyle = '#1b1612'; lw(4); g.beginPath(); g.ellipse(x, y, 22, 27 * lid, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  }
  // brows bounce on the beat
  const browC = ['blonde', 'platinum', 'white', 'grey'].includes(tr.hair_colour) ? shade(hair, -0.45) : hairDark;
  g.strokeStyle = browC; lw(tr.brows === 'thick' ? 14 : tr.brows === 'thin' ? 5 : 9);
  for (const s of [-1, 1]) { const by = -50 - beat * 7; g.beginPath(); g.moveTo(s * 24, by + 4); g.quadraticCurveTo(s * 44, by - 8, s * 66, by + 2); g.stroke(); }

  // ---- hair on top ----
  /** Fills the top of the head above a hairline. */
  const cap = (centre: number, sides: number, grow: number, fill = hair) => {
    g.save(); g.beginPath(); g.moveTo(-260, -400); g.lineTo(260, -400); g.lineTo(260, sides); g.lineTo(FX + 12, sides);
    g.quadraticCurveTo(0, centre * 2 - sides, -FX - 12, sides); g.lineTo(-260, sides); g.closePath(); g.clip();
    ell(0, -6, FX + grow, FY + grow, fill); g.restore();
  };
  if (!covered) {
    if (style === 'bald') { g.globalAlpha = 0.25; ell(-30, -100, 34, 16, '#fff'); g.globalAlpha = 1; }
    else if (style === 'buzz') { g.globalAlpha = 0.85; cap(-78, -30, 4); g.globalAlpha = 1; }
    else if (style === 'short' || style === 'quiff') {
      cap(-70, -20, 14);
      g.fillStyle = hair; g.beginPath(); g.moveTo(-100, -80); g.quadraticCurveTo(-20, -60, 60, -96); g.quadraticCurveTo(0, -130, -100, -80); g.fill();
      if (style === 'quiff') { g.beginPath(); g.moveTo(-70, -110); g.bezierCurveTo(-60, -210, 70, -215, 90, -150); g.quadraticCurveTo(40, -170, 20, -110); g.fill(); }
    } else if (style === 'curly_short' || style === 'afro' || style === 'long_curly') {
      cap(-66, -24, 16);
      for (let i = 0; i <= 10; i++) { const a = Math.PI * (1.08 + 0.84 * (i / 10)); ell(Math.cos(a) * 112, -10 + Math.sin(a) * 128, 30, 30, hair); }
      g.strokeStyle = shade(hair, 0.18); lw(3); for (let i = 1; i < 10; i += 2) { const a = Math.PI * (1.08 + 0.84 * (i / 10)); g.beginPath(); g.arc(Math.cos(a) * 112, -10 + Math.sin(a) * 128, 16, Math.PI * 1.1, Math.PI * 1.6); g.stroke(); }
    } else if (style === 'long_straight' || style === 'long_wavy' || style === 'bob') {
      cap(-80, 0, 16);
      // a side parting with curtains of hair over the ears
      g.fillStyle = hair;
      g.beginPath(); g.moveTo(-10, -140); g.quadraticCurveTo(-110, -110, -FX - 10, 40); g.lineTo(-FX - 26, 40); g.quadraticCurveTo(-140, -150, -10, -140); g.fill();
      g.beginPath(); g.moveTo(-10, -140); g.quadraticCurveTo(100, -120, FX + 10, 40); g.lineTo(FX + 26, 40); g.quadraticCurveTo(150, -150, -10, -140); g.fill();
      if (style === 'bob') { g.save(); g.beginPath(); g.ellipse(0, -6, FX + 16, FY + 16, 0, 0, Math.PI * 2); g.clip(); g.fillRect(-200, -200, 400, 145); g.restore(); }
      g.strokeStyle = hairDark; lw(4); g.beginPath(); g.moveTo(-10, -140); g.quadraticCurveTo(-50, -110, -70, -70); g.stroke();
    } else { // locs, braids, ponytail, bun: hair pulled back
      cap(-84, -26, 10);
      g.strokeStyle = hairDark; lw(3); for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * 26, -84 + Math.abs(i) * 4); g.quadraticCurveTo(i * 30, -120, i * 18, -138); g.stroke(); }
    }
  } else if (tr.head_covering === 'cap') {
    cap(-60, -40, 16, cover);
    g.fillStyle = shade(cover, -0.18); g.beginPath(); g.ellipse(0, -58, 150, 26, 0, Math.PI, Math.PI * 2); g.fill();
    g.fillStyle = shade(cover, 0.15); ell(0, -146, 10, 6, shade(cover, 0.15));
    g.strokeStyle = shade(cover, -0.25); lw(3); g.beginPath(); g.moveTo(0, -146); g.quadraticCurveTo(-6, -100, 0, -64); g.stroke();
  } else if (tr.head_covering === 'beanie') {
    cap(-50, -40, 18, cover);
    g.fillStyle = shade(cover, -0.15); g.beginPath(); g.roundRect(-FX - 18, -80, (FX + 18) * 2, 42, 18); g.fill();
    g.strokeStyle = shade(cover, -0.3); lw(3); for (let x = -FX; x <= FX; x += 22) { g.beginPath(); g.moveTo(x, -76); g.lineTo(x, -42); g.stroke(); }
  } else { // headscarf
    cap(-58, 30, 20, cover);
    ell(30, -150, 36, 26, shade(cover, -0.12)); ell(-6, -156, 30, 22, cover);
    g.strokeStyle = shade(cover, -0.22); lw(4); g.beginPath(); g.moveTo(-FX, -30); g.quadraticCurveTo(0, -80, FX, -30); g.stroke();
  }

  // ---- fringe over the forehead ----
  const fr = tr.fringe ?? 'none';
  if (!covered && fr !== 'none' && style !== 'bald' && style !== 'buzz') {
    g.save(); g.beginPath(); g.ellipse(0, -6, FX + 14, FY + 14, 0, 0, Math.PI * 2); g.clip(); g.fillStyle = hair;
    g.beginPath();
    if (fr === 'straight') { // blunt bangs down to the brows
      g.moveTo(-FX - 14, -170); g.lineTo(FX + 14, -170); g.lineTo(FX + 14, -40);
      for (let i = 8; i >= 0; i--) { const x = -FX + (2 * FX * i) / 8; g.lineTo(x, -60 - (i % 2) * 7); }
      g.lineTo(-FX - 14, -40);
    } else if (fr === 'side_swept') { // a sweep from a side parting across the forehead
      g.moveTo(-FX - 14, -170); g.lineTo(FX + 14, -170); g.lineTo(FX + 14, 0);
      g.bezierCurveTo(FX - 10, -60, 30, -66, -20, -66); g.quadraticCurveTo(-70, -66, -FX - 14, -40);
    } else { // curtain: parted in the middle, framing the face
      g.moveTo(-FX - 14, -170); g.lineTo(FX + 14, -170); g.lineTo(FX + 14, 20);
      g.bezierCurveTo(FX - 30, -40, 40, -60, 4, -118); g.lineTo(-4, -118); g.bezierCurveTo(-40, -60, -FX + 30, -40, -FX - 14, 20);
    }
    g.closePath(); g.fill();
    g.strokeStyle = hairDark; lw(3); g.stroke(); g.restore();
  }

  // ---- glasses ----
  if (tr.glasses !== 'none') {
    const sun = tr.glasses === 'sunglasses';
    g.strokeStyle = '#15151b'; lw(7);
    for (const s of [-1, 1]) {
      g.beginPath(); g.roundRect(s * 44 - 34, -34, 68, 56, 22);
      if (sun) { g.fillStyle = '#15151b'; g.fill(); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(s * 44 - 18, -24, 10, 30); } else { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fill(); }
      g.stroke();
    }
    g.beginPath(); g.moveTo(-10, -10); g.quadraticCurveTo(0, -18, 10, -10); g.stroke();
    g.beginPath(); g.moveTo(-78, -12); g.lineTo(-FX, -4); g.moveTo(78, -12); g.lineTo(FX, -4); g.stroke();
  }
}
