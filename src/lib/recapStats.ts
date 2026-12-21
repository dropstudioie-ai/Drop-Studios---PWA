import { supabase } from './supabase';

/** What a member did in their recap; their app logs it (staff previews don't count). */
export type RecapEvent = 'open' | 'top10' | 'end' | 'video' | 'share';
export const logRecap = (e: RecapEvent) => { void supabase.rpc('log_recap_event', { p_event: e }).then(() => null, () => null); };

export interface RecapStats {
  members: number; opened: number; reached_end: number; videos: number; shared: number;
  by_day: { day: string; opened: number; total: number }[];
  top10: { rank: number; name: string; first_opened_at: string | null; top10_seen_at: string | null; last_opened_at: string | null; opens: number | null; video_made_at: string | null; shared_at: string | null }[];
}
export async function fetchRecapStats(): Promise<RecapStats> {
  const { data, error } = await supabase.rpc('admin_recap_stats');
  if (error) throw new Error(error.message);
  return data as RecapStats;
}
