import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAsync } from '../lib/useAsync';
import { Spinner, useToast } from './ui';

interface Recap { year: number; kind: 'share' | 'thanks' | 'avatar'; path: string }

const publicUrl = (path: string) => supabase.storage.from('assistant-media').getPublicUrl(path).data.publicUrl;

async function loadRecaps(): Promise<Recap[]> {
  const res = await supabase.rpc('my_teacher_recaps');
  if (res.error) throw res.error;
  return (res.data ?? []) as Recap[];
}

async function asFile(url: string, name: string) {
  const blob = await (await fetch(url)).blob();
  return new File([blob], name, { type: blob.type || 'application/octet-stream' });
}

function saveFile(file: File) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** The instructor's year-end videos and avatar, with Share and Save buttons. Hidden when there's nothing to show. */
export function TeacherRecapCard() {
  const data = useAsync(loadRecaps, []);
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const list = data.data ?? [];
  if (!list.length) return null;
  const year = list[0].year;
  const of = (k: Recap['kind']) => list.find((r) => r.year === year && r.kind === k);
  const videos = [['share', `My ${year} at Drop`, 'Made for your Instagram Story'], ['thanks', 'Thank you', 'A thank you from Drop']] as const;
  const avatar = of('avatar');

  async function act(key: string, path: string, name: string, share: boolean) {
    setBusy(key);
    try {
      const file = await asFile(publicUrl(path), name);
      if (share && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: name });
      else { saveFile(file); toast(share ? 'Saved. Share it from your phone’s gallery.' : 'Saved.'); }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast('Couldn’t get the file. Please try again.', 'error');
    } finally { setBusy(null); }
  }

  return (
    <section className="card mt-6 overflow-hidden" aria-labelledby="recap-h">
      <div className="bg-ink p-5 text-white">
        <p className="text-sm font-bold uppercase tracking-widest text-accent-400">Your {year} at Drop 🎬</p>
        <h2 id="recap-h" className="mt-1 text-2xl font-black">Thank you for an amazing year!</h2>
        <p className="mt-1 text-sm text-white/80">Your videos are ready. Share them on your Story and tag Drop 💛</p>
      </div>
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        {videos.map(([kind, title, hint]) => {
          const v = of(kind);
          if (!v) return null;
          const name = `${title.replace(/\s+/g, '-')}.mp4`;
          return (
            <div key={kind}>
              <video src={publicUrl(v.path)} controls playsInline preload="metadata" className="aspect-[9/16] w-full rounded-2xl bg-black" />
              <p className="mt-2 font-display font-extrabold">{title}</p>
              <p className="text-xs text-muted">{hint}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button className="btn-accent btn-sm" disabled={!!busy} onClick={() => void act(`s-${kind}`, v.path, name, true)}>{busy === `s-${kind}` ? <Spinner /> : 'Share'}</button>
                <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void act(`d-${kind}`, v.path, name, false)}>{busy === `d-${kind}` ? <Spinner /> : 'Save video'}</button>
              </div>
            </div>
          );
        })}
      </div>
      {avatar && (
        <div className="flex items-center gap-4 border-t border-line p-5">
          <img src={publicUrl(avatar.path)} alt="Your Drop avatar" className="h-20 w-20 shrink-0 rounded-full object-cover" />
          <div className="min-w-0">
            <p className="font-display font-extrabold">Your Drop avatar</p>
            <p className="text-xs text-muted">Use it as your profile picture if you like, or add your own photo in <Link to="/account" className="font-semibold text-brand-700">your account</Link>.</p>
            <button className="btn-ghost btn-sm mt-2" disabled={!!busy} onClick={() => void act('avatar', avatar.path, 'Drop-avatar.jpg', false)}>{busy === 'avatar' ? <Spinner /> : 'Save picture'}</button>
          </div>
        </div>
      )}
    </section>
  );
}
