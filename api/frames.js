// Takes a few still frames from a video someone posted tagging Drop, so Thamires
// (who can look at images but not watch video) can compliment it.
// Only videos Thamires has actually received are accepted: the URL must be on
// Instagram's CDN and already recorded in assistant_mentions.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';

const run = promisify(execFile);
const META_CDN = /(^|\.)(fbsbx\.com|cdninstagram\.com|fbcdn\.net)$/i;
const MAX_BYTES = 60 * 1024 * 1024;
const POSITIONS = [0.15, 0.4, 0.65, 0.9];

const isMetaCdn = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' && META_CDN.test(x.hostname); } catch { return false; }
};

async function known(url) {
  const base = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!base || !key) throw new Error('Supabase is not configured');
  const r = await fetch(`${base}/rest/v1/rpc/assistant_media_known`, {
    method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_url: url }),
  });
  return r.ok && (await r.json()) === true;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const url = typeof req.body?.url === 'string' ? req.body.url : '';
  if (!isMetaCdn(url)) return res.status(400).json({ error: 'Not an Instagram video' });
  try {
    if (!(await known(url))) return res.status(403).json({ error: 'Unknown video' });
  } catch (e) { return res.status(500).json({ error: e.message }); }

  const dir = await mkdtemp(join(tmpdir(), 'frames-'));
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok || !isMetaCdn(r.url)) return res.status(502).json({ error: 'Could not download the video' });
    if (Number(r.headers.get('content-length') || 0) > MAX_BYTES) return res.status(413).json({ error: 'Video too large' });
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'Video too large' });
    const file = join(dir, 'in');
    await writeFile(file, buf);

    // Length of the video, from ffmpeg's own description of the file.
    const probe = await run(ffmpegPath, ['-hide_banner', '-i', file]).catch((e) => e);
    const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(String(probe.stderr ?? ''));
    const seconds = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
    if (!seconds) return res.status(422).json({ error: 'Not a readable video' });

    const frames = [];
    for (const [i, p] of POSITIONS.entries()) {
      const out = join(dir, `f${i}.jpg`);
      // Never enlarged: frames are at most 768px wide, smaller videos keep their own size.
      await run(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-ss', (seconds * p).toFixed(2), '-i', file,
        '-frames:v', '1', '-vf', "scale='min(768,iw)':-2", '-q:v', '4', '-y', out]).catch(() => null);
      const jpg = await readFile(out).catch(() => null);
      if (jpg?.length) frames.push(jpg.toString('base64'));
    }
    if (!frames.length) return res.status(422).json({ error: 'No frames could be read' });
    return res.status(200).json({ frames, seconds: Math.round(seconds) });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
