import { supabase } from './supabase';
import { live } from './preview';
import { unwrap } from '../api';

/** A teen (12–17) linked to the parent's account. Teens have no login; the parent books for them. */
export interface Teen {
  teen_id: string;
  full_name: string;
  date_of_birth: string;
  age: number;
  medical_notes: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  collected_by: string | null;
  consent_at: string;
  upcoming: { booking_id: string; session_id: string; title: string; starts_at: string; ends_at: string; instructor: string | null; pass_owner: 'teen' | 'parent' | null; is_ticket: boolean }[];
  passes: { membership_id: string; plan_name: string; classes_remaining: number; expires_at: string | null }[];
}

export interface TeenPass { membership_id: string; plan_name: string; classes_remaining: number; expires_at: string | null; owner: 'teen' | 'parent' }
export interface TeenOption { teen_id: string; full_name: string; age: number; booking_id: string | null; issue: string | null; passes: TeenPass[] }

export interface TeenInput {
  full_name: string;
  date_of_birth: string;
  medical_notes: string;
  emergency_name: string;
  emergency_phone: string;
  collected_by: string;
}

const args = (t: TeenInput) => ({
  p_full_name: t.full_name, p_date_of_birth: t.date_of_birth, p_medical_notes: t.medical_notes,
  p_emergency_name: t.emergency_name, p_emergency_phone: t.emergency_phone, p_collected_by: t.collected_by,
});

export const TEEN_MIN_AGE = 12;
export const TEEN_MAX_AGE = 17;

/** Age in whole years on a given day (YYYY-MM-DD strings). */
export function ageOn(dob: string, day: string): number {
  const [y, m, d] = dob.split('-').map(Number);
  const [ty, tm, td] = day.split('-').map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

export const teens = {
  mine: async () => unwrap(await supabase.rpc('my_teens')) as Teen[],
  add: async (t: TeenInput, consent: boolean) =>
    unwrap(await live().rpc('add_teen', { ...args(t), p_consent: consent })) as { teen_id: string },
  update: async (teenId: string, t: TeenInput) =>
    unwrap(await live().rpc('update_teen', { p_teen_id: teenId, ...args(t) })),
  remove: async (teenId: string) => unwrap(await live().rpc('remove_teen', { p_teen_id: teenId })),
  options: async (sessionId: string) => unwrap(await supabase.rpc('teen_booking_options', { p_session_id: sessionId })) as TeenOption[],
  book: async (sessionId: string, teenId: string, membershipId: string | null) =>
    unwrap(await live().rpc('book_class_for_teen', { p_session_id: sessionId, p_teen_id: teenId, p_membership_id: membershipId })) as {
      booking_id: string; classes_remaining: number; pass_owner: 'teen' | 'parent';
    },
  cancel: async (bookingId: string) =>
    unwrap(await live().rpc('cancel_teen_booking', { p_booking_id: bookingId })) as { status: string; class_restored: boolean; late: boolean },
  givePass: async (membershipId: string, teenId: string) =>
    unwrap(await live().rpc('give_pass_to_teen', { p_membership_id: membershipId, p_teen_id: teenId })),
};
