// Wellhub (formerly Gympass) Booking API, Access Control API and webhooks.
// Shared by wellhub-sync and wellhub-webhook. The pure parts (payloads, signature, sync plan) are
// tested in wellhub.test.ts; the API client takes its fetch function as a parameter for the same reason.
//
// Reference: Wellhub's Postman collection "Quick Start Guide | Booking & Access Control API"
// (Booking API v1 for classes and slots, v2 for answering a booking, Access Control v1 for check-ins).

export type WellhubEnv = 'sandbox' | 'production';

export interface WellhubConfig {
  environment: WellhubEnv;
  baseUrl: string;
  gymId: number;
  token: string;
  /** Gym product the classes are sold under; found with GET /setup/v1/gyms/{gym}/products. */
  productId: number | null;
}

export function wellhubBaseUrl(env: WellhubEnv): string {
  return env === 'production' ? 'https://api.partners.gympass.com' : 'https://apitesting.partners.gympass.com';
}

/** Read from Supabase secrets. Null when the integration isn't configured (functions then do nothing). */
export function wellhubConfig(get: (k: string) => string | undefined = (k) => Deno.env.get(k)): WellhubConfig | null {
  const environment = get('WELLHUB_ENV') === 'production' ? 'production' : 'sandbox';
  const gymId = Number(get('WELLHUB_GYM_ID'));
  const token = get('WELLHUB_API_TOKEN') ?? '';
  if (!Number.isInteger(gymId) || gymId <= 0 || !token) return null;
  const product = Number(get('WELLHUB_PRODUCT_ID'));
  return {
    environment,
    baseUrl: (get('WELLHUB_API_URL') || wellhubBaseUrl(environment)).replace(/\/$/, ''),
    gymId,
    token,
    productId: Number.isInteger(product) && product > 0 ? product : null,
  };
}

// ---------------------------------------------------------------------------
// Webhook signature: HMAC-SHA1 of the raw request body with the webhook secret, hex, in X-Gympass-Signature.
// ---------------------------------------------------------------------------
export async function wellhubSignature(secret: string, rawBody: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyWellhubSignature(secret: string, rawBody: string, header: string | null): Promise<boolean> {
  if (!secret || !header) return false;
  const expected = await wellhubSignature(secret, rawBody);
  const got = header.trim().toLowerCase().replace(/^sha1=/, '');
  if (got.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Webhook events
// ---------------------------------------------------------------------------
export type WellhubEvent =
  | { kind: 'booking_requested'; eventId: string; gymId: number | null; bookingNumber: string; slotId: number; classId: number | null; user: WellhubUser; at: Date }
  | { kind: 'booking_cancelled'; late: boolean; eventId: string; gymId: number | null; bookingNumber: string; user: WellhubUser; at: Date }
  | { kind: 'checkin'; eventId: string; gymId: number | null; productId: number | null; bookingNumber: string | null; user: WellhubUser; at: Date }
  | { kind: 'unknown'; eventType: string; eventId: string };

export interface WellhubUser { id: string; name: string | null; email: string | null }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Booking events send milliseconds, check-ins seconds. */
export function eventTime(ts: unknown, fallback = new Date()): Date {
  const n = num(ts);
  if (n == null || n <= 0) return fallback;
  return new Date(n < 1e12 ? n * 1000 : n);
}

/** "booking-requested", "booking.requested", "booking-late-canceled", "checkin", "check-in"… */
function eventKind(type: string): 'request' | 'cancel' | 'late_cancel' | 'checkin' | null {
  const t = type.toLowerCase().replace(/[^a-z]/g, '');
  if (t.includes('checkin')) return 'checkin';
  if (t.includes('late') && t.includes('cancel')) return 'late_cancel';
  if (t.includes('cancel')) return 'cancel';
  if (t.includes('request')) return 'request';
  return null;
}

export function parseWellhubEvent(body: unknown): WellhubEvent {
  const b = obj(body);
  const type = str(b.event_type) ?? '';
  const d = obj(b.event_data);
  const u = obj(d.user);
  const slot = obj(d.slot);
  const gym = obj(d.gym);
  const fullName = str(u.name) ?? ([str(u.first_name), str(u.last_name)].filter(Boolean).join(' ') || null);
  const user: WellhubUser = { id: str(u.unique_token) ?? str(u.gympass_id) ?? '', name: fullName, email: str(u.email) };
  const at = eventTime(d.timestamp);
  const kind = eventKind(type);
  // booking-requested/-canceled: slot.booking_number; checkin-booking-occurred: booking.booking_number.
  const bookingNumber = str(slot.booking_number) ?? str(obj(d.booking).booking_number) ?? str(d.booking_number);
  // Check-ins carry no event id: the user and the moment identify one.
  const eventId = str(d.event_id) ?? str(b.event_id) ?? `${type || 'event'}:${user.id}:${num(d.timestamp) ?? ''}:${bookingNumber ?? ''}`;
  const gymId = num(slot.gym_id) ?? num(gym.id);

  if (kind === 'request' && bookingNumber && num(slot.id) != null && user.id) {
    return { kind: 'booking_requested', eventId, gymId, bookingNumber, slotId: num(slot.id)!, classId: num(slot.class_id), user, at };
  }
  if ((kind === 'cancel' || kind === 'late_cancel') && bookingNumber) {
    return { kind: 'booking_cancelled', late: kind === 'late_cancel', eventId, gymId, bookingNumber, user, at };
  }
  if (kind === 'checkin' && user.id) {
    const productId = num(gym.product) ?? num(obj(gym.product).id) ?? num(obj(gym.product).product_id);
    return { kind: 'checkin', eventId, gymId, productId, bookingNumber, user, at };
  }
  return { kind: 'unknown', eventType: type, eventId };
}

/**
 * What we keep of a webhook message: everything except where the user was when they checked in
 * (event_data.location) and their phone number, which we don't need.
 */
export function storablePayload(body: unknown): unknown {
  const b = obj(body);
  if (!Object.keys(b).length) return body ?? null;
  const d = { ...obj(b.event_data) };
  delete d.location;
  if (d.user) { const u = { ...obj(d.user) }; delete u.phone_number; delete u.phone; d.user = u; }
  return { ...b, event_data: d };
}

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------
export interface StyleRow { id: string; name: string; slug: string; description: string | null }
export interface SessionRow {
  id: string; style_id: string; title: string; starts_at: string; ends_at: string; capacity: number; booked_count: number;
  room: string | null; status: 'scheduled' | 'cancelled'; is_special: boolean; instructor_name: string | null;
}
export interface StudioRules { timezone: string; bookingWindowDays: number; cancellationCutoffMinutes: number }

/** "2026-12-08T18:30:00+00:00" in the studio's time zone (Wellhub wants local times with their offset). */
export function localIso(at: Date, timeZone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23', timeZoneName: 'longOffset',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const m = /GMT([+-]\d{2}):?(\d{2})?/.exec(parts.timeZoneName ?? '');
  const offset = m ? `${m[1]}:${m[2] ?? '00'}` : '+00:00';
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offset}`;
}

export function classBody(style: StyleRow, productId: number) {
  return {
    name: style.name.slice(0, 255),
    description: (style.description?.trim() || `${style.name} dance class at Drop Studios.`).slice(0, 2000),
    bookable: true,
    visible: true,
    product_id: productId,
    reference: style.slug,
  };
}

export function slotBody(s: SessionRow, productId: number, rules: StudioRules) {
  const start = new Date(s.starts_at);
  const minutes = Math.round((new Date(s.ends_at).getTime() - start.getTime()) / 60_000);
  return {
    occur_date: localIso(start, rules.timezone),
    status: 1,
    room: (s.room ?? 'Studio').slice(0, 200),
    length_in_minutes: Math.min(Math.max(minutes, 1), 200),
    total_capacity: Math.min(s.capacity, 32000),
    total_booked: Math.min(s.booked_count, s.capacity),
    product_id: productId,
    booking_window: {
      opens_at: localIso(new Date(start.getTime() - rules.bookingWindowDays * 86_400_000), rules.timezone),
      closes_at: localIso(start, rules.timezone),
    },
    cancellable_until: localIso(new Date(start.getTime() - rules.cancellationCutoffMinutes * 60_000), rules.timezone),
    instructors: s.instructor_name ? [{ name: s.instructor_name, substitute: false }] : [],
  };
}

/** Everything about a slot except how many are booked (that changes all the time and is PATCHed). */
export function slotFingerprint(body: ReturnType<typeof slotBody>): string {
  const { total_booked: _b, total_capacity: _c, ...rest } = body;
  return JSON.stringify(rest);
}
export const classFingerprint = (body: ReturnType<typeof classBody>) => JSON.stringify(body);

// ---------------------------------------------------------------------------
// Sync plan: what to change on Wellhub so it matches our timetable.
// ---------------------------------------------------------------------------
export interface ClassMapping { style_id: string; wellhub_class_id: number; synced_fingerprint: string }
export interface SlotMapping {
  id: number; session_id: string | null; wellhub_class_id: number; wellhub_slot_id: number;
  synced_fingerprint: string; synced_booked: number; synced_capacity: number;
}

export type SyncOp =
  | { op: 'create_class'; style: StyleRow; body: ReturnType<typeof classBody> }
  | { op: 'update_class'; style: StyleRow; classId: number; body: ReturnType<typeof classBody> }
  | { op: 'create_slot'; session: SessionRow; body: ReturnType<typeof slotBody> }
  | { op: 'update_slot'; session: SessionRow; mapping: SlotMapping; body: ReturnType<typeof slotBody> }
  | { op: 'patch_slot'; session: SessionRow; mapping: SlotMapping; total_booked: number; total_capacity: number }
  | { op: 'delete_slot'; mapping: SlotMapping; sessionId: string | null; reason: string };

/** A session goes on Wellhub when it is a regular class (not a workshop) that hasn't started. */
export function isListable(s: SessionRow, now: Date): boolean {
  return s.status === 'scheduled' && !s.is_special && new Date(s.starts_at) > now;
}

/**
 * `sessions`: every session in the booking window plus every future session that already has a slot.
 * Slots of sessions that are in the past are left alone (check-ins can still arrive for them).
 */
export function planSync(input: {
  now: Date; productId: number; rules: StudioRules; styles: StyleRow[]; sessions: SessionRow[];
  classes: ClassMapping[]; slots: SlotMapping[];
}): SyncOp[] {
  const ops: SyncOp[] = [];
  const styleById = new Map(input.styles.map((s) => [s.id, s]));
  const classByStyle = new Map(input.classes.map((c) => [c.style_id, c]));
  const sessionById = new Map(input.sessions.map((s) => [s.id, s]));
  const slotBySession = new Map(input.slots.filter((m) => m.session_id).map((m) => [m.session_id!, m]));
  const windowEnd = input.now.getTime() + input.rules.bookingWindowDays * 86_400_000;

  const listable = input.sessions.filter((s) => isListable(s, input.now) && styleById.has(s.style_id));

  // Classes for every style that has something to list.
  for (const styleId of new Set(listable.map((s) => s.style_id))) {
    const style = styleById.get(styleId)!;
    const body = classBody(style, input.productId);
    const mapped = classByStyle.get(styleId);
    if (!mapped) ops.push({ op: 'create_class', style, body });
    else if (mapped.synced_fingerprint !== classFingerprint(body)) ops.push({ op: 'update_class', style, classId: mapped.wellhub_class_id, body });
  }

  for (const s of listable) {
    const mapping = slotBySession.get(s.id);
    const body = slotBody(s, input.productId, input.rules);
    if (!mapping) {
      if (new Date(s.starts_at).getTime() <= windowEnd) ops.push({ op: 'create_slot', session: s, body });
      continue;
    }
    const classId = classByStyle.get(s.style_id)?.wellhub_class_id;
    if (classId != null && classId !== mapping.wellhub_class_id) {
      // The session changed style: the slot belongs to another class now. Replace it.
      ops.push({ op: 'delete_slot', mapping, sessionId: s.id, reason: 'style_changed' });
      ops.push({ op: 'create_slot', session: s, body });
    } else if (mapping.synced_fingerprint !== slotFingerprint(body)) {
      ops.push({ op: 'update_slot', session: s, mapping, body });
    } else if (mapping.synced_booked !== body.total_booked || mapping.synced_capacity !== body.total_capacity) {
      ops.push({ op: 'patch_slot', session: s, mapping, total_booked: body.total_booked, total_capacity: body.total_capacity });
    }
  }

  // Slots whose class was cancelled, deleted or turned into a workshop before it happened.
  for (const m of input.slots) {
    const s = m.session_id ? sessionById.get(m.session_id) : undefined;
    if (!m.session_id) { ops.push({ op: 'delete_slot', mapping: m, sessionId: null, reason: 'session_deleted' }); continue; }
    if (!s) continue; // in the past or outside what was loaded: leave it
    if (new Date(s.starts_at) <= input.now) continue;
    if (s.status === 'cancelled') ops.push({ op: 'delete_slot', mapping: m, sessionId: s.id, reason: 'class_cancelled' });
    else if (s.is_special) ops.push({ op: 'delete_slot', mapping: m, sessionId: s.id, reason: 'now_a_workshop' });
  }
  return ops;
}

// ---------------------------------------------------------------------------
// API client
// ---------------------------------------------------------------------------
export class WellhubApiError extends Error {
  constructor(public status: number, public path: string, public body: string) {
    super(`Wellhub ${status} on ${path}: ${body.slice(0, 300)}`);
  }
}

/** First numeric id in a create response: {"classes":[{"id":1}]}, {"results":[{"id":1}]}, {"id":1}… */
export function createdId(body: unknown): number | null {
  const b = obj(body);
  if (num(b.id) != null) return num(b.id);
  for (const k of ['classes', 'slots', 'results', 'data']) {
    const v = b[k];
    if (Array.isArray(v) && v.length) { const id = num(obj(v[0]).id); if (id != null) return id; }
    if (v && typeof v === 'object' && !Array.isArray(v)) { const id = createdId(v); if (id != null) return id; }
  }
  return null;
}

export interface RemoteClass { id: number; name: string; reference: string | null; product_id: number | null }
export interface RemoteSlot { id: number; class_id: number; occur_date: string }

/** Wellhub returns dates like "2021-03-09T07:00:00Z[UTC]". */
export function parseWellhubDate(s: string): Date {
  return new Date(s.replace(/\[[^\]]*\]$/, ''));
}

export function wellhubApi(cfg: WellhubConfig, fetchFn: typeof fetch = fetch) {
  async function call(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const res = await fetchFn(`${cfg.baseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/json', 'Content-Type': 'application/json', ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new WellhubApiError(res.status, `${method} ${path}`, text);
    try { return text ? JSON.parse(text) : null; } catch { return text; }
  }
  const gym = `/gyms/${cfg.gymId}`;
  return {
    async products(): Promise<{ product_id: number; name: string }[]> {
      const r = obj(await call('GET', `/setup/v1${gym}/products`));
      return (Array.isArray(r.products) ? r.products : []).map((p) => ({ product_id: num(obj(p).product_id)!, name: str(obj(p).name) ?? '' }));
    },
    async classes(): Promise<RemoteClass[]> {
      const r = obj(await call('GET', `/booking/v1${gym}/classes`));
      return (Array.isArray(r.classes) ? r.classes : []).map((c) => {
        const o = obj(c);
        return { id: num(o.id)!, name: str(o.name) ?? '', reference: str(o.reference), product_id: num(o.product_id) };
      });
    },
    async createClass(body: ReturnType<typeof classBody>): Promise<number> {
      const r = await call('POST', `/booking/v1${gym}/classes`, { classes: [body] });
      const id = createdId(r);
      if (id == null) throw new WellhubApiError(200, 'POST classes', `no class id in ${JSON.stringify(r)}`);
      return id;
    },
    updateClass: (classId: number, body: ReturnType<typeof classBody>) => call('PUT', `/booking/v1${gym}/classes/${classId}`, body),
    async slots(classId: number, from: string, to: string): Promise<RemoteSlot[]> {
      const q = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const r = obj(await call('GET', `/booking/v1${gym}/classes/${classId}/slots?${q}`));
      const list = Array.isArray(r.results) ? r.results : Array.isArray(r.slots) ? r.slots : [];
      return list.map((x) => { const o = obj(x); return { id: num(o.id)!, class_id: num(o.class_id) ?? classId, occur_date: str(o.occur_date) ?? '' }; });
    },
    async createSlot(classId: number, body: ReturnType<typeof slotBody>): Promise<number> {
      const r = await call('POST', `/booking/v1${gym}/classes/${classId}/slots`, body);
      const id = createdId(r);
      if (id == null) throw new WellhubApiError(200, 'POST slots', `no slot id in ${JSON.stringify(r)}`);
      return id;
    },
    updateSlot: (classId: number, slotId: number, body: ReturnType<typeof slotBody>) =>
      call('PUT', `/booking/v1${gym}/classes/${classId}/slots/${slotId}`, body),
    patchSlot: (classId: number, slotId: number, counts: { total_booked: number; total_capacity: number }) =>
      call('PATCH', `/booking/v1${gym}/classes/${classId}/slots/${slotId}`, counts),
    deleteSlot: (classId: number, slotId: number) => call('DELETE', `/booking/v1${gym}/classes/${classId}/slots/${slotId}`),
    /** Validate Booking: our answer to a booking request. Must arrive within 15 minutes. */
    answerBooking: (bookingNumber: string, answer: 'RESERVED' | 'REJECTED', reason?: string | null) =>
      call('PATCH', `/booking/v2${gym}/bookings/${encodeURIComponent(bookingNumber)}`, answerBody(answer, reason)),
    /**
     * The studio cancels a booking: v2 takes the status word CANCELLED_BY_GYM (the deprecated v1 used the
     * number 5). WELLHUB_GYM_CANCEL_STATUS overrides it if the sandbox wants another value.
     */
    cancelBookingByGym: (bookingNumber: string, reason: string) =>
      call('PATCH', `/booking/v2${gym}/bookings/${encodeURIComponent(bookingNumber)}`,
        { status: gymCancelStatus(), reason: reason.slice(0, 200) || 'Cancelled by the studio' }),
    /** Access Control API: confirms the visit, which is what Wellhub pays for. */
    validateCheckin: (wellhubUserId: string) =>
      call('POST', '/access/v1/validate', { gympass_id: wellhubUserId }, { 'X-Gym-Id': String(cfg.gymId) }),
  };
}
export type WellhubApi = ReturnType<typeof wellhubApi>;

export function gymCancelStatus(get: (k: string) => string | undefined = (k) => Deno.env.get(k)): number | string {
  const v = get('WELLHUB_GYM_CANCEL_STATUS')?.trim();
  if (!v) return 'CANCELLED_BY_GYM';
  return /^\d+$/.test(v) ? Number(v) : v;
}

const REJECT_TEXT: Record<string, string> = {
  class_full: 'Class is full',
  class_cancelled: 'Class was cancelled',
  class_started: 'Class has already started',
  already_booked: 'Already booked into this class',
  unknown_slot: 'Class is no longer available',
  one_class_a_day: 'One class a day with Wellhub at Drop',
};

/** Wellhub requires a reason_category on every rejection (Booking API, Validate Booking v2). */
const REJECT_CATEGORY: Record<string, string> = {
  class_full: 'CLASS_IS_FULL',
  class_cancelled: 'CLASS_HAS_BEEN_CANCELED',
  class_started: 'CHECK_IN_AND_CANCELATION_WINDOWS_CLOSED',
  already_booked: 'USER_IS_ALREADY_BOOKED',
  unknown_slot: 'CLASS_NOT_FOUND',
  one_class_a_day: 'USAGE_RESTRICTION',
};

export function answerBody(answer: 'RESERVED' | 'REJECTED', reason?: string | null) {
  if (answer === 'RESERVED') return { status: 'RESERVED' };
  return {
    status: 'REJECTED',
    reason: REJECT_TEXT[reason ?? ''] ?? 'Class is not available',
    reason_category: REJECT_CATEGORY[reason ?? ''] ?? 'GENERAL_ERROR',
  };
}
