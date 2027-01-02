import type { Subscription } from '../domain/subscription';
import { live } from '../lib/preview';
import { supabase, AppError, errorCode } from '../lib/supabase';
import { messageFor } from '../domain/messages';
import type {
  AppSettings, Booking, BookingOptions, ClassSession, DanceStyle, Instructor, Membership,
  MembershipPlan, MemberMatch, PauseAllowance, Profile, Roster, StaffSession, UpcomingBooking } from './types';

// Thin typed wrappers over Supabase. Anything that changes bookings,
// allowances or memberships is an RPC executed atomically on the server.

function unwrap<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) {
    const code = errorCode(res.error);
    const raw = (res.error as { message?: string }).message ?? '';
    throw new AppError(code, code ? messageFor(code) : raw || messageFor(null));
  }
  return res.data as T;
}

// Columns members may read (the booking numbers are staff-only).
const SESSION_SELECT = 'id,template_id,title,style_id,instructor_id,starts_at,ends_at,level,room,is_special,ticket_price_cents,status,cancel_reason,style:dance_styles(id,name,color,slug),instructor:instructors(id,full_name)';

export const api = {
  settings: async () => unwrap(await supabase.from('app_settings').select('*').single()) as AppSettings,

  styles: async () =>
    unwrap(await supabase.from('dance_styles').select('*').eq('is_active', true).order('sort_order')) as DanceStyle[],

  instructors: async () =>
    unwrap(await supabase.from('instructors').select('*').eq('is_active', true).order('full_name')) as Instructor[],

  plans: async () =>
    unwrap(await supabase.from('membership_plans').select('*').eq('is_active', true).order('sort_order')) as MembershipPlan[],

  planByCode: async (code: string) =>
    unwrap(await supabase.from('membership_plans').select('*').eq('code', code).eq('is_active', true).maybeSingle()) as MembershipPlan | null,

  planStyles: async (planId: string) =>
    (unwrap(await supabase.from('plan_styles').select('style_id').eq('plan_id', planId)) as { style_id: string }[]).map((r) => r.style_id),

  // GET, so the service worker can keep a copy for offline viewing.
  sessions: async (fromIso: string, toIso: string) =>
    unwrap(await supabase.rpc('timetable', { p_from: fromIso, p_to: toIso }, { get: true })) as ClassSession[],

  session: async (id: string) => {
    const list = unwrap(await supabase.rpc('timetable', { p_session_id: id }, { get: true })) as ClassSession[];
    if (!list[0]) throw new AppError('session_not_found', messageFor('session_not_found'));
    return list[0];
  },

  // ---- Staff (instructors see only the classes they teach) ----
  staffSessions: async (fromIso: string, toIso: string) =>
    unwrap(await supabase.rpc('staff_sessions', { p_from: fromIso, p_to: toIso })) as StaffSession[],
  roster: async (sessionId: string) =>
    unwrap(await supabase.rpc('staff_roster', { p_session_id: sessionId })) as Roster,
  findMembers: async (query: string) =>
    unwrap(await supabase.rpc('staff_find_members', { p_query: query })) as MemberMatch[],
  staffBook: async (sessionId: string, userId: string) =>
    unwrap(await supabase.rpc('staff_book_member', { p_session_id: sessionId, p_user_id: userId })) as { booking_id: string; classes_remaining: number },
  photoRequirementMet: async () => Boolean(unwrap(await supabase.rpc('has_profile_photo'))),
  friendOffer: async (sessionId: string) =>
    Boolean(unwrap(await supabase.rpc('friend_offer', { p_session_id: sessionId }))),
  myGuest: async (bookingId: string) =>
    ((unwrap(await supabase.from('session_guests').select('guest_name').eq('host_booking_id', bookingId).maybeSingle()) as { guest_name: string } | null)?.guest_name ?? null),
  staffBookSelf: async (sessionId: string) =>
    unwrap(await supabase.rpc('staff_book_self', { p_session_id: sessionId })) as { booking_id: string },
  isStaffFreeBooking: async (bookingId: string) =>
    Boolean((unwrap(await supabase.from('bookings').select('staff_free').eq('id', bookingId).maybeSingle()) as { staff_free: boolean } | null)?.staff_free),
  setAttendance: async (bookingId: string, status: 'attended' | 'no_show' | 'booked') =>
    unwrap(await supabase.rpc('admin_set_attendance', { p_booking_id: bookingId, p_status: status })),

  /** Upcoming classes the member is booked for, with their friends. */
  myUpcoming: async () => unwrap(await supabase.rpc('my_upcoming_bookings')) as UpcomingBooking[],
  /** Book for me and friends (1 class credit each). */
  bookWithGuests: async (sessionId: string, membershipId: string | null, names: string[]) =>
    unwrap(await live().rpc('book_class_with_guests', { p_session_id: sessionId, p_membership_id: membershipId, p_guest_names: names })) as { booking_id: string; classes_remaining: number; attended?: boolean },
  addGuests: async (bookingId: string, names: string[]) =>
    unwrap(await live().rpc('add_guests', { p_booking_id: bookingId, p_guest_names: names })) as { classes_remaining: number },
  cancelGuest: async (guestId: string) =>
    unwrap(await live().rpc('cancel_guest', { p_guest_id: guestId })) as { class_restored: boolean; late: boolean },

  myBookingsBetween: async (fromIso: string, toIso: string) =>
    unwrap(
      await supabase.from('bookings').select('id, session_id, status, session:class_sessions!inner(starts_at)')
        .eq('status', 'booked').gte('session.starts_at', fromIso).lt('session.starts_at', toIso),
    ) as Pick<Booking, 'id' | 'session_id' | 'status'>[],

  myBookings: async (userId: string) =>
    unwrap(
      await supabase.from('bookings').select(`*, session:class_sessions(${SESSION_SELECT}), payment:payments!bookings_payment_id_fkey(kind, amount_cents)`)
        .eq('user_id', userId).order('booked_at', { ascending: false }).limit(200),
    ) as Booking[],

  /** Monthly memberships. Empty (not an error) on a database without them yet. */
  mySubscriptions: async (userId: string): Promise<Subscription[]> => {
    const { data, error } = await supabase.from('member_subscriptions')
      .select('id, status, end_reason, periods_paid, total_periods, next_billing_on, current_period_ends_on, cancel_effective_on, provider_cancel_sent_at, plan_snapshot, created_at')
      .eq('user_id', userId).order('created_at', { ascending: false });
    return error ? [] : (data as Subscription[]);
  },

  /** Whether a monthly member can pay next month now (no classes left), and its price. */
  canPayEarly: async (subscriptionId: string) =>
    unwrap(await supabase.rpc('can_pay_early', { p_subscription_id: subscriptionId })) as
      { ok: boolean; issue: string | null; price_cents: number; currency: string; class_count: number; next_billing_on: string | null; payments_left: number },

  /** A loyalty reward added in the last hour (shown after signing up again). */
  hasRecentReward: async (userId: string) => {
    const { data } = await supabase.from('memberships').select('id')
      .eq('user_id', userId).like('plan_name', 'Loyalty reward%')
      .gte('created_at', new Date(Date.now() - 3_600_000).toISOString()).limit(1);
    return Boolean(data?.length);
  },

  myMemberships: async (userId: string) =>
    unwrap(
      await supabase.from('memberships')
        .select('*, state, purchase:membership_purchases(*), pauses:membership_pauses(*)')
        .eq('user_id', userId).order('created_at', { ascending: false }),
    ) as Membership[],

  isFirstTimeCustomer: async () => unwrap(await supabase.rpc('is_first_time_customer')) as boolean,

  bookingOptions: async (sessionId: string) =>
    unwrap(await supabase.rpc('booking_options', { p_session_id: sessionId })) as BookingOptions,

  book: async (sessionId: string, membershipId?: string | null) =>
    unwrap(await live().rpc('book_class', { p_session_id: sessionId, p_membership_id: membershipId ?? null })) as {
      booking_id: string; membership_id: string; classes_remaining: number;
    },

  cancel: async (bookingId: string) =>
    unwrap(await live().rpc('cancel_booking', { p_booking_id: bookingId })) as {
      status: string; class_restored: boolean; late: boolean;
    },

  pauseAllowance: async (userId?: string) =>
    unwrap(await supabase.rpc('pause_allowance', { p_user_id: userId ?? null })) as PauseAllowance,

  pause: async (membershipId: string, startsOn: string, endsOn: string, reason?: string, override = false) =>
    unwrap(await supabase.rpc('pause_membership', {
      p_membership_id: membershipId, p_starts_on: startsOn, p_ends_on: endsOn,
      p_reason: reason ?? null, p_override_limits: override,
    })) as { pause_id: string; expires_at: string },

  resume: async (membershipId: string, reason?: string) =>
    unwrap(await supabase.rpc('resume_membership', { p_membership_id: membershipId, p_reason: reason ?? null })) as { expires_at: string },

  profile: async (userId: string) =>
    unwrap(await supabase.from('profiles').select('*').eq('id', userId).single()) as Profile,

  updateProfile: async (userId: string, patch: Partial<Pick<Profile, 'full_name' | 'phone' | 'marketing_opt_in' | 'date_of_birth' | 'notify_email' | 'notify_push'>>) =>
    unwrap(await supabase.from('profiles').update(patch).eq('id', userId).select().single()) as Profile,

  paymentStatus: async (paymentId: string) =>
    unwrap(await supabase.from('payments').select('id, kind, status, is_test, amount_cents, currency, failure_reason, plan_snapshot').eq('id', paymentId).maybeSingle()) as {
      id: string; kind: 'membership' | 'ticket' | 'drop_in' | 'gift' | 'rental'; status: string; is_test: boolean; amount_cents: number; currency: string; failure_reason: string | null; plan_snapshot?: { plan_name?: string } | null;
    } | null,
};

export { unwrap, SESSION_SELECT };
