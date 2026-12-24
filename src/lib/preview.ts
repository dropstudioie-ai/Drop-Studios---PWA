import { supabase } from './supabase';
import { setViewAsTarget } from './viewAs';

/** Admin "view as member / visitor": the app shows what they see, but nothing can be booked, cancelled or paid. */
export type PreviewMode = 'member' | 'visitor' | 'instructor' | null;
const KEY = 'drop.preview';
let mode: PreviewMode = (() => { try { const v = sessionStorage.getItem(KEY); return v === 'member' || v === 'visitor' || v === 'instructor' ? v : null; } catch { return null; } })();
export const previewMode = () => mode;
export function setPreviewMode(m: PreviewMode) {
  mode = m;
  if (m !== 'member' && m !== 'instructor') setViewAsTarget(null);
  try { if (m) sessionStorage.setItem(KEY, m); else sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
/** Supabase client for actions that change something: refused while previewing. */
export function live() {
  if (mode) throw new Error('preview_mode');
  return supabase;
}
