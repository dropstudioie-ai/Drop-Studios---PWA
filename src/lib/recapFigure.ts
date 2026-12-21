// The year's top 10 each have a "collectible figure" of themselves (a boxed vinyl toy made from their
// photo). Members' figures are private: stored in the recap-figures bucket, readable only by that member and admins.
import { supabase } from './supabase';

export const FIGURE_BUCKET = 'recap-figures';
export const figurePath = (userId: string) => `${userId}/figure.webp`;

/** A short-lived link to the member's figure, or null when they don't have one. */
export async function fetchFigure(userId: string | undefined): Promise<string | null> {
  if (!userId) return null;
  const { data, error } = await supabase.storage.from(FIGURE_BUCKET).createSignedUrl(figurePath(userId), 60 * 60);
  return error ? null : data?.signedUrl ?? null;
}
