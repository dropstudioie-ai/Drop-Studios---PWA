import type { MembershipPlan } from '../domain/plans';
import type { MembershipState, PauseWindow } from '../domain/membership';

export type { MembershipPlan };

export interface AppSettings {
  timezone: string;
  booking_window_days: number;
  cancellation_cutoff_minutes: number;
  late_cancel_restores_class: boolean;
  no_show_restores_class: boolean;
  activation_policy: 'on_purchase' | 'on_first_booking';
  max_pause_days_per_year: number;
  min_pause_days: number;
  expiry_reminder_days: number;
  expiry_reminders_enabled: boolean;
  /** Instructor's % of workshop ticket sales (the rest is the studio's). */
  workshop_instructor_share_pct?: number;
}

export interface DanceStyle {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  is_active: boolean;
  sort_order: number;
  drop_in_price_cents: number | null;
  level?: string | null;
  what_to_wear?: string | null;
  what_to_bring?: string | null;
  first_class?: string | null;
  details_confirmed?: boolean;
}

export interface Instructor {
  id: string;
  full_name: string;
  bio: string | null;
  photo_url: string | null;
  instagram: string | null;
  is_active: boolean;
}

export interface ClassTemplate {
  id: string;
  title: string;
  style_id: string;
  instructor_id: string | null;
  weekday: number;
  start_time: string;
  duration_minutes: number;
  capacity: number;
  level: string | null;
  room: string | null;
  is_special: boolean;
  ticket_price_cents: number | null;
  is_active: boolean;
  valid_from: string;
  valid_until: string | null;
}

export interface ClassSession {
  id: string;
  template_id: string | null;
  title: string;
  style_id: string;
  instructor_id: string | null;
  starts_at: string;
  ends_at: string;
  /** Members only ever see this, never the numbers. */
  availability: Availability;
  level: string | null;
  room: string | null;
  is_special: boolean;
  ticket_price_cents: number | null;
  member_ticket_price_cents?: number | null;
  /** Early-bird workshops: the lower price, the full price after, and how many tickets are left at the lower price. */
  early_ticket_price_cents?: number | null;
  full_ticket_price_cents?: number | null;
  early_tickets_left?: number | null;
  status: 'scheduled' | 'cancelled';
  cancel_reason: string | null;
  /** A theme or workshop organised by the instructor. */
  event?: SessionEvent | null;
  style?: Pick<DanceStyle, 'id' | 'name' | 'color' | 'slug'> | null;
  instructor?: Pick<Instructor, 'id' | 'full_name'> | null;
}

export interface SessionEvent {
  id: string;
  kind: 'special_class' | 'workshop';
  title: string;
  description: string | null;
  dress_code: string | null;
  emoji: string | null;
  artwork_path?: string | null;
}

export type Availability = 'available' | 'almost_full' | 'full';

/** What instructors and admins see: the numbers and roster highlights. */
export interface StaffSession extends ClassSession {
  capacity: number;
  booked_count: number;
  birthdays: number;
  new_members: number;
  attended?: number;
  no_shows?: number;
  late_cancels?: number;
}

export interface RosterEntry {
  booking_id: string;
  user_id: string;
  full_name: string;
  avatar_path: string | null;
  email?: string | null;
  phone?: string | null;
  guest_name?: string | null;
  guest_count?: number;
  /** Friends this member brings (credit: paid with a class from their pack; otherwise a free friend offer). */
  guests?: { name: string; credit: boolean }[];
  status: BookingStatus;
  class_restored: boolean;
  booked_at: string;
  kind: 'membership' | 'ticket' | 'drop_in' | 'staff';
  plan_name: string | null;
  is_new: boolean;
  is_birthday: boolean;
  turning: number | null;
  /** When they were checked in (scanned or marked by staff). */
  checked_in_at?: string | null;
  /** True when they scanned the class QR themselves. */
  self_checked_in?: boolean;
  /** A teen (under 18) booked by their parent: never photographed. */
  teen?: boolean;
  age?: number | null;
  guardian_name?: string | null;
  guardian_phone?: string | null;
  medical_notes?: string | null;
  emergency_name?: string | null;
  emergency_phone?: string | null;
  collected_by?: string | null;
}

export interface Roster {
  session_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  booked_count: number;
  status: 'scheduled' | 'cancelled';
  bookings: RosterEntry[];
  /** Wellhub users holding a spot (no Drop account). Older servers may not send it. */
  wellhub?: WellhubRosterEntry[];
}

export interface WellhubRosterEntry {
  id: string;
  full_name: string;
  status: 'reserved' | 'attended';
  checked_in_at: string | null;
  booked_at: string;
  environment: 'sandbox' | 'production';
  /** Checked in at the studio without booking first. */
  walk_in?: boolean;
  /** Checked in by staff rather than on the Wellhub app. */
  manual?: boolean;
  /** Wellhub validated the visit (what it pays for). */
  confirmed?: boolean;
  confirm_error?: string | null;
}

export interface MemberMatch {
  id: string;
  full_name: string;
  email: string | null;
  phone?: string | null;
  avatar_path: string | null;
}

export type BookingStatus = 'booked' | 'cancelled' | 'late_cancelled' | 'attended' | 'no_show' | 'pending_payment';

export interface Booking {
  id: string;
  user_id: string;
  session_id: string;
  membership_id: string | null;
  payment_id: string | null;
  status: BookingStatus;
  class_restored: boolean;
  booked_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
  session?: ClassSession;
  payment?: { kind: 'membership' | 'ticket' | 'drop_in'; amount_cents?: number } | null;
}

export interface MembershipPurchase {
  id: string;
  plan_id: string;
  plan_code: string;
  plan_name: string;
  first_time_only: boolean;
  price_cents: number;
  currency: string;
  class_count: number;
  validity_days: number;
  style_access: 'single' | 'multi';
  allowed_style_ids: string[];
  selected_style_id: string | null;
  activation_policy: 'on_purchase' | 'on_first_booking';
  is_test: boolean;
  purchased_at: string;
  payment_id: string;
}

export interface MembershipPause extends PauseWindow {
  id: string;
  membership_id: string;
  original_ends_on: string;
  reason: string | null;
  created_at: string;
}

export interface Membership {
  id: string;
  user_id: string;
  plan_name: string;
  style_access: 'single' | 'multi';
  selected_style_id: string | null;
  classes_total: number;
  classes_remaining: number;
  /** Class credits from a cancelled Drop In only book classes up to this Drop In price. */
  max_class_price_cents?: number | null;
  activated_at: string | null;
  expires_at: string | null;
  base_expires_at: string | null;
  admin_status: 'valid' | 'cancelled';
  is_test: boolean;
  created_at: string;
  /** Set for monthly memberships (one row per billing month or 3-month cycle). */
  subscription_id?: string | null;
  state: MembershipState;
  purchase: MembershipPurchase;
  pauses: MembershipPause[];
}

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: 'customer' | 'instructor' | 'admin';
  /** Admins only: full admin (true) or manager without financial information (false). */
  finance_access?: boolean;
  marketing_opt_in: boolean;
  avatar_path: string | null;
  date_of_birth: string | null;
  /** Reminders by email / phone notifications (on by default). */
  notify_email?: boolean;
  notify_push?: boolean;
  created_at: string;
}

export interface BookingOptions {
  authenticated: boolean;
  session_issue: string | null;
  my_booking_id?: string | null;
  my_booking_is_ticket?: boolean | null;
  pending_hold_booking_id?: string | null;
  ticket_price_cents?: number | null;
  member_ticket_price_cents?: number | null;
  ticket_is_member_price?: boolean;
  drop_in_price_cents?: number | null;
  has_profile_photo?: boolean;
  eligible_membership_id?: string | null;
  memberships?: { membership_id: string; plan_name: string; state: MembershipState; classes_remaining: number; issue: string | null }[];
  alternatives?: { id: string; title: string; starts_at: string; availability: Availability }[];
  cancellation_cutoff_minutes?: number;
  late_cancel_restores_class?: boolean;
}

export interface PauseAllowance {
  year: number;
  used_days: number;
  max_days: number;
  remaining_days: number;
  min_days: number;
}

/** A class the member is booked for (home page), with the friends they're bringing. */
export interface UpcomingBooking {
  booking_id: string; session_id: string; title: string; starts_at: string; ends_at: string;
  style: string | null; color: string | null; instructor: string | null;
  is_ticket: boolean; is_special: boolean; late: boolean; cutoff_minutes: number; late_restores: boolean;
  spots_left: number; membership_id: string | null; plan_name: string | null; credits_left: number | null; can_add_friends: boolean;
  friends: { id: string; name: string; credit: boolean }[];
}
