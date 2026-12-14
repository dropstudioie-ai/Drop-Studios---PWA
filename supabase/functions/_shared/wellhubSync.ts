// Keeps Wellhub in step with our timetable, and follows up on webhook work that couldn't finish.
// Run by wellhub-sync (cron, every 10 minutes) and after each Wellhub booking for that one class.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import {
  classFingerprint, localIso, parseWellhubDate, planSync, slotFingerprint, WellhubApiError,
  type ClassMapping, type RemoteSlot, type SessionRow, type SlotMapping, type StudioRules, type StyleRow, type SyncOp,
  type WellhubApi, type WellhubConfig,
} from './wellhub.ts';

const SESSION_COLS = 'id, style_id, title, starts_at, ends_at, capacity, booked_count, room, status, is_special, instructors(full_name)';

type RawSession = Omit<SessionRow, 'instructor_name'> & { instructors: { full_name: string } | { full_name: string }[] | null };
const toSession = (r: RawSession): SessionRow => {
  const i = Array.isArray(r.instructors) ? r.instructors[0] : r.instructors;
  const { instructors: _i, ...rest } = r;
  return { ...rest, instructor_name: i?.full_name ?? null };
};

export async function studioRules(db: SupabaseClient): Promise<StudioRules> {
  const { data } = await db.from('app_settings').select('timezone, booking_window_days, cancellation_cutoff_minutes').maybeSingle();
  return {
    timezone: data?.timezone ?? 'Europe/Dublin',
    bookingWindowDays: data?.booking_window_days ?? 21,
    cancellationCutoffMinutes: data?.cancellation_cutoff_minutes ?? 30,
  };
}

// The gym's product rarely changes: remember it while this function instance is warm, so each
// booking doesn't cost an extra call to Wellhub.
const productCache = new Map<string, number>();

export async function resolveProductId(cfg: WellhubConfig, api: WellhubApi): Promise<number> {
  if (cfg.productId) return cfg.productId;
  const key = `${cfg.environment}:${cfg.gymId}`;
  const cached = productCache.get(key);
  if (cached) return cached;
  const products = await api.products();
  if (products.length === 1) { productCache.set(key, products[0].product_id); return products[0].product_id; }
  throw new Error(`Set WELLHUB_PRODUCT_ID: the gym has ${products.length} products (${products.map((p) => `${p.product_id} ${p.name}`).join(', ')})`);
}

export interface SyncResult {
  dryRun: boolean;
  productId: number;
  planned: { op: string; what: string }[];
  done: number;
  errors: string[];
  answersRetried: number;
  expired: number;
  checkinsRetried: number;
}

function describe(op: SyncOp): { op: string; what: string } {
  switch (op.op) {
    case 'create_class': case 'update_class': return { op: op.op, what: op.style.name };
    case 'create_slot': case 'update_slot': return { op: op.op, what: `${op.session.title} ${op.body.occur_date}` };
    case 'patch_slot': return { op: op.op, what: `${op.session.title} ${op.session.starts_at}: ${op.total_booked}/${op.total_capacity}` };
    case 'delete_slot': return { op: op.op, what: `slot ${op.mapping.wellhub_slot_id} (${op.reason})` };
  }
}

/** Sessions to consider: the booking window, plus anything in the future that already has a slot. */
async function loadState(db: SupabaseClient, env: string, now: Date, rules: StudioRules) {
  const windowEnd = new Date(now.getTime() + rules.bookingWindowDays * 86_400_000).toISOString();
  const [{ data: styles, error: e1 }, { data: inWindow, error: e2 }, { data: classes, error: e3 }, { data: slots, error: e4 }] = await Promise.all([
    db.from('dance_styles').select('id, name, slug, description'),
    db.from('class_sessions').select(SESSION_COLS).gt('starts_at', now.toISOString()).lte('starts_at', windowEnd),
    db.from('wellhub_classes').select('style_id, wellhub_class_id, synced_fingerprint').eq('environment', env),
    db.from('wellhub_slots').select('id, session_id, wellhub_class_id, wellhub_slot_id, synced_fingerprint, synced_booked, synced_capacity, class_sessions!inner(starts_at)')
      .eq('environment', env).gt('class_sessions.starts_at', now.toISOString()),
  ]);
  const { data: orphans, error: e5 } = await db.from('wellhub_slots')
    .select('id, session_id, wellhub_class_id, wellhub_slot_id, synced_fingerprint, synced_booked, synced_capacity')
    .eq('environment', env).is('session_id', null);
  const err = e1 ?? e2 ?? e3 ?? e4 ?? e5;
  if (err) throw new Error(`load failed: ${err.message}`);

  const sessions = (inWindow as unknown as RawSession[]).map(toSession);
  const known = new Set(sessions.map((s) => s.id));
  const mappedIds = (slots ?? []).map((m) => m.session_id as string).filter((id) => !known.has(id));
  if (mappedIds.length) {
    const { data: more, error } = await db.from('class_sessions').select(SESSION_COLS).in('id', mappedIds);
    if (error) throw new Error(`load failed: ${error.message}`);
    sessions.push(...(more as unknown as RawSession[]).map(toSession));
  }
  const slotMappings = [...(slots ?? []), ...(orphans ?? [])].map((m) => {
    const { class_sessions: _s, ...rest } = m as SlotMapping & { class_sessions?: unknown };
    return rest as SlotMapping;
  });
  return { styles: (styles ?? []) as StyleRow[], sessions, classes: (classes ?? []) as ClassMapping[], slots: slotMappings };
}

export async function runSync(db: SupabaseClient, api: WellhubApi, cfg: WellhubConfig,
  opts: { dryRun?: boolean; now?: Date; onlySessionId?: string } = {}): Promise<SyncResult> {
  const env = cfg.environment;
  const now = opts.now ?? new Date();
  const rules = await studioRules(db);
  const productId = await resolveProductId(cfg, api);
  const state = await loadState(db, env, now, rules);
  let ops = planSync({ now, productId, rules, ...state });
  if (opts.onlySessionId) ops = ops.filter((o) => o.op === 'patch_slot' && o.session.id === opts.onlySessionId);

  const result: SyncResult = { dryRun: !!opts.dryRun, productId, planned: ops.map(describe), done: 0, errors: [], answersRetried: 0, expired: 0, checkinsRetried: 0 };
  if (opts.dryRun) return result;

  const classIdByStyle = new Map(state.classes.map((c) => [c.style_id, c.wellhub_class_id]));
  let remoteClasses: Awaited<ReturnType<WellhubApi['classes']>> | null = null;
  const remoteSlots = new Map<number, RemoteSlot[]>();
  const fail = (op: SyncOp, e: unknown) => result.errors.push(`${op.op} ${describe(op).what}: ${(e as Error).message}`);

  for (const op of ops) {
    try {
      if (op.op === 'create_class') {
        // Adopt a class we created before (same reference) instead of listing it twice.
        remoteClasses ??= await api.classes();
        const existing = remoteClasses.find((c) => c.reference === op.style.slug);
        let id: number;
        if (existing) { id = existing.id; await api.updateClass(id, op.body); } else id = await api.createClass(op.body);
        const { error } = await db.from('wellhub_classes').upsert({ environment: env, style_id: op.style.id, wellhub_class_id: id,
          product_id: productId, synced_fingerprint: classFingerprint(op.body), synced_at: new Date().toISOString() });
        if (error) throw new Error(error.message);
        classIdByStyle.set(op.style.id, id);
      } else if (op.op === 'update_class') {
        await api.updateClass(op.classId, op.body);
        await db.from('wellhub_classes').update({ synced_fingerprint: classFingerprint(op.body), product_id: productId, synced_at: new Date().toISOString() })
          .eq('environment', env).eq('style_id', op.style.id);
      } else if (op.op === 'create_slot') {
        const classId = classIdByStyle.get(op.session.style_id);
        if (classId == null) throw new Error('class not on Wellhub');
        // Adopt a slot already there for this class and time (e.g. after a failed save).
        if (!remoteSlots.has(classId)) {
          const to = new Date(now.getTime() + (rules.bookingWindowDays + 1) * 86_400_000);
          remoteSlots.set(classId, await api.slots(classId, localIso(now, rules.timezone), localIso(to, rules.timezone)));
        }
        const at = new Date(op.session.starts_at).getTime();
        const existing = remoteSlots.get(classId)!.find((r) => parseWellhubDate(r.occur_date).getTime() === at);
        let slotId: number;
        if (existing) { slotId = existing.id; await api.updateSlot(classId, slotId, op.body); } else slotId = await api.createSlot(classId, op.body);
        const { error } = await db.from('wellhub_slots').insert({ environment: env, session_id: op.session.id, wellhub_class_id: classId,
          wellhub_slot_id: slotId, synced_fingerprint: slotFingerprint(op.body), synced_booked: op.body.total_booked,
          synced_capacity: op.body.total_capacity });
        if (error) throw new Error(error.message);
      } else if (op.op === 'update_slot') {
        await api.updateSlot(op.mapping.wellhub_class_id, op.mapping.wellhub_slot_id, op.body);
        await db.from('wellhub_slots').update({ synced_fingerprint: slotFingerprint(op.body), synced_booked: op.body.total_booked,
          synced_capacity: op.body.total_capacity, synced_at: new Date().toISOString() }).eq('id', op.mapping.id);
      } else if (op.op === 'patch_slot') {
        await api.patchSlot(op.mapping.wellhub_class_id, op.mapping.wellhub_slot_id, { total_booked: op.total_booked, total_capacity: op.total_capacity });
        await db.from('wellhub_slots').update({ synced_booked: op.total_booked, synced_capacity: op.total_capacity, synced_at: new Date().toISOString() })
          .eq('id', op.mapping.id);
      } else if (op.op === 'delete_slot') {
        try {
          await api.deleteSlot(op.mapping.wellhub_class_id, op.mapping.wellhub_slot_id);
        } catch (e) {
          if (!(e instanceof WellhubApiError && e.status === 404)) throw e; // already gone
        }
        await db.from('wellhub_slots').delete().eq('id', op.mapping.id);
        // Deleting the slot cancels its Wellhub bookings on their side; give the spots back here.
        if (op.sessionId) await db.rpc('wellhub_release_session', { p_env: env, p_session_id: op.sessionId });
      }
      result.done++;
    } catch (e) {
      fail(op, e);
    }
  }

  if (!opts.onlySessionId) await followUps(db, api, cfg, result);
  return result;
}

/** Booking answers and check-in validations that didn't get through the first time. */
async function followUps(db: SupabaseClient, api: WellhubApi, cfg: WellhubConfig, result: SyncResult) {
  const env = cfg.environment;
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: pending } = await db.from('wellhub_bookings').select('id, booking_number, answer, reject_reason, answer_attempts')
    .eq('environment', env).is('answered_at', null).gt('requested_at', since).lt('answer_attempts', 10);
  for (const b of pending ?? []) {
    result.answersRetried++;
    await sendAnswer(db, api, b);
  }
  const { data: n } = await db.rpc('wellhub_expire_unanswered', { p_env: env });
  result.expired = typeof n === 'number' ? n : 0;

  // Matched check-ins whose validation failed for a reason worth retrying (Wellhub or network down).
  const { data: checkins } = await db.from('wellhub_checkins').select('id, wellhub_user_id, validate_error')
    .eq('environment', env).is('validated_at', null).not('booking_id', 'is', null)
    .gt('created_at', new Date(Date.now() - 30 * 60_000).toISOString());
  for (const c of checkins ?? []) {
    // 404 too: Wellhub can take a moment to record a check-in, so "not found" just after it arrives is worth asking again.
    if (c.validate_error && !/^(5\d\d|404|network)/.test(c.validate_error)) continue;
    result.checkinsRetried++;
    await validateCheckin(db, api, c.id, c.wellhub_user_id);
  }
}

export async function sendAnswer(db: SupabaseClient, api: WellhubApi,
  b: { id: string; booking_number: string; answer: 'RESERVED' | 'REJECTED'; reject_reason: string | null; answer_attempts: number }) {
  try {
    await api.answerBooking(b.booking_number, b.answer, b.reject_reason);
    await db.from('wellhub_bookings').update({ answered_at: new Date().toISOString(), answer_error: null, answer_attempts: b.answer_attempts + 1 }).eq('id', b.id);
    return true;
  } catch (e) {
    await db.from('wellhub_bookings').update({ answer_error: errorText(e), answer_attempts: b.answer_attempts + 1 }).eq('id', b.id);
    return false;
  }
}

// waitsMs: when Wellhub says the check-in isn't found (it can take a few seconds to record one), wait this long and ask
// again, once per entry. Used right after a check-in arrives; staff get an answer at once and the sync retries later.
export async function validateCheckin(db: SupabaseClient, api: WellhubApi, checkinId: string, wellhubUserId: string,
  waitsMs: number[] = []) {
  for (let attempt = 0; ; attempt++) {
    try {
      await api.validateCheckin(wellhubUserId);
      await db.from('wellhub_checkins').update({ validated_at: new Date().toISOString(), validate_error: null }).eq('id', checkinId);
      return true;
    } catch (e) {
      if (e instanceof WellhubApiError && e.status === 404 && attempt < waitsMs.length) {
        await new Promise((r) => setTimeout(r, waitsMs[attempt]));
        continue;
      }
      await db.from('wellhub_checkins').update({ validate_error: errorText(e) }).eq('id', checkinId);
      return false;
    }
  }
}

export function errorText(e: unknown): string {
  if (e instanceof WellhubApiError) return `${e.status}: ${e.body.slice(0, 300)}`;
  return `network: ${(e as Error).message}`.slice(0, 300);
}
