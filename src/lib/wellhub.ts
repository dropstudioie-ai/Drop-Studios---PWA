import { supabase } from './supabase';
import { unwrap } from '../api';

/** Staff actions on Wellhub guests (wellhub-staff edge function). Errors carry a message code. */
async function staff<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('wellhub-staff', { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const payload = await ctx.json().catch(() => null);
      if (payload?.error) throw Object.assign(new Error(payload.error), { code: payload.error });
    }
    throw error;
  }
  return data as T;
}

export const wellhubStaff = {
  checkIn: (bookingId: string) =>
    staff<{ checked_in: boolean; confirmed: boolean; confirm_error: string | null }>({ action: 'checkin', booking_id: bookingId }),
  undoCheckIn: (bookingId: string) => staff<{ ok: true }>({ action: 'undo_checkin', booking_id: bookingId }),
  cancel: (bookingId: string, reason: string) => staff<{ ok: true }>({ action: 'cancel', booking_id: bookingId, reason }),
  retryAnswer: (bookingId: string) => staff<{ ok: true }>({ action: 'retry_answer', booking_id: bookingId }),
  retryCheckIn: (checkinId: string) => staff<{ ok: true }>({ action: 'retry_checkin', checkin_id: checkinId }),
};

export type WellhubEnv = 'production' | 'sandbox';

export interface WellhubSummary {
  requests: number; accepted: number; rejected: number; rejected_reasons: Record<string, number>;
  cancelled: number; late_cancelled: number; cancelled_by_studio: number; expired: number;
  attended: number; walk_ins: number; checked_in_by_staff: number; no_shows: number; upcoming: number;
  avg_hours_booked_ahead: number | null;
  unique_users: number; new_users: number; returning_users: number; already_members: number; became_members: number;
  visits: number; visits_confirmed: number; visits_unconfirmed: number;
  checkins_not_matched: number; checkins_not_matched_reasons: Record<string, number>;
  member_attendance: number; classes_with_wellhub: number; classes_listed: number;
}

export interface WellhubGroupRow { classes: number; booked: number; attended: number; walk_ins: number; no_shows: number; late_cancelled?: number; cancelled?: number; rejected?: number }

export interface WellhubMonth {
  month: string; booked: number; attended: number; no_shows: number; late_cancelled: number; visits_confirmed: number; unique_users: number;
  estimated_cents: number | null; visits_without_rate: number | null; payout_cents: number | null; payout_visits: number | null; payout_note: string | null;
}

export interface WellhubUserRow {
  wellhub_user_id: string; full_name: string; email?: string | null; first_seen: string; last_seen: string; is_new: boolean;
  visits: number; bookings: number; walk_ins: number; no_shows: number; late_cancelled: number; favourite_style: string | null;
  profile_id?: string | null; became_member: boolean; spent_after_cents?: number | null;
}

export interface WellhubBookingRow {
  id: string; booking_number: string; wellhub_user_id: string; full_name: string; email?: string | null; title: string | null; class_at: string;
  style: string | null; teacher: string | null; status: string; shown_status: string; walk_in: boolean; answer: 'RESERVED' | 'REJECTED';
  reject_reason: string | null; requested_at: string; answered_at: string | null; answer_error: string | null; answer_attempts: number;
  cancelled_at: string | null; cancel_reason: string | null; checked_in_at: string | null; checked_in_by_staff: boolean;
}

export interface WellhubCheckinRow {
  id: string; wellhub_user_id: string; full_name: string; checked_in_at: string; booking_id: string | null; title: string | null; starts_at: string | null;
  manual: boolean; validated_at: string | null; validate_error: string | null; unmatched_reason: string | null; rate_cents?: number | null;
}

export interface WellhubReport {
  environment: WellhubEnv; from: string; to: string; can_see_money: boolean; environments: WellhubEnv[];
  summary: WellhubSummary;
  by_style: (WellhubGroupRow & { style: string })[];
  by_teacher: (WellhubGroupRow & { teacher: string })[];
  by_slot: (WellhubGroupRow & { weekday: number; time: string; style: string })[];
  by_month: WellhubMonth[];
  classes: { session_id: string; title: string; starts_at: string; teacher: string | null; style: string | null; capacity: number; booked_total: number;
    wellhub_booked: number; attended: number; walk_ins: number; no_shows: number; cancelled: number; rejected: number }[];
  users: WellhubUserRow[];
  bookings: WellhubBookingRow[];
  checkins: WellhubCheckinRow[];
  finance: null | {
    estimated_cents: number | null; visits_without_rate: number; payouts_cents: number | null; converted_spend_cents: number;
    rates: { valid_from: string; visit_cents: number; note: string | null }[];
  };
  attention: {
    last_sync_at: string | null; last_event_at: string | null; slots_listed: number; events_unhandled: number;
    answers_failed: { id: string; full_name: string | null; booking_number: string; requested_at: string; status: string; error: string | null }[];
    visits_not_confirmed: { id: string; full_name: string | null; checked_in_at: string; title: string | null; manual: boolean; error: string | null }[];
    checkins_not_matched: { id: string; full_name: string | null; checked_in_at: string; reason: string | null }[];
  };
}

export const wellhubReport = async (from: string, to: string, env: WellhubEnv) =>
  unwrap(await supabase.rpc('admin_wellhub_report', { p_from: from, p_to: to, p_env: env })) as WellhubReport;

export const setWellhubRate = async (validFrom: string, cents: number | null, note?: string) =>
  unwrap(await supabase.rpc('admin_set_wellhub_rate', { p_valid_from: validFrom, p_visit_cents: cents, p_note: note ?? null }));

export const setWellhubPayout = async (month: string, cents: number | null, visits?: number | null, note?: string) =>
  unwrap(await supabase.rpc('admin_set_wellhub_payout', { p_month: month, p_amount_cents: cents, p_visits_paid: visits ?? null, p_note: note ?? null }));

/** Plain-English labels for the codes the database uses. */
export const WELLHUB_REJECT: Record<string, string> = {
  class_full: 'Class full', class_cancelled: 'Class cancelled', class_started: 'Class had started',
  already_booked: 'Already booked', unknown_slot: 'Class no longer on Wellhub',
  one_class_a_day: 'Already has a class that day',
};
export const WELLHUB_STATUS: Record<string, string> = {
  reserved: 'Booked', upcoming: 'Booked', attended: 'Came', no_show: 'No-show', cancelled: 'Cancelled', late_cancelled: 'Late cancel',
  cancelled_by_studio: 'Cancelled by studio', rejected: 'Turned down', expired: 'Expired (no answer)',
};
export const WELLHUB_UNMATCHED: Record<string, string> = {
  no_class: 'No class on at that time', class_full: 'Class was full', one_class_a_day: 'Already had a class today',
  unknown: 'Not matched',
};

/**
 * Plain English for an error saved from a call to Wellhub ("403: {...}" or "network: ...").
 * The raw text stays in the database for troubleshooting.
 */
export function wellhubErrorText(raw: string | null | undefined): string {
  if (!raw) return '';
  if (raw.startsWith('network')) return 'Couldn\u2019t reach Wellhub; it will be tried again';
  const m = raw.match(/^(\d{3}):\s*(.*)$/s);
  if (!m) return raw;
  const status = Number(m[1]);
  let detail = m[2].trim();
  try {
    const j = JSON.parse(detail);
    detail = j?.errors?.[0]?.message ?? j?.message ?? j?.Message ?? j?.error ?? '';
  } catch { /* not JSON: keep the text */ }
  detail = String(detail).slice(0, 120);
  const what = status >= 500 ? 'Wellhub had a problem; it will be tried again'
    : status === 401 || status === 403 ? 'Wellhub said no'
    : status === 404 ? 'Wellhub couldn\u2019t find it'
    : `Wellhub error ${status}`;
  return detail ? `${what}: ${detail}` : what;
}
