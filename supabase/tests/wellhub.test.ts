import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { ADMIN_URL, as, createTestDatabase, createUser, service, user } from './harness';

const run = ADMIN_URL ? describe : describe.skip;

run('database: Wellhub bookings, cancellations and check-ins', () => {
  let ctx: Awaited<ReturnType<typeof createTestDatabase>>;
  let db: pg.Client;
  let admin: string;
  let slotSeq = 1000;

  beforeAll(async () => {
    ctx = await createTestDatabase();
    db = ctx.db;
    admin = await createUser(db, 'Admin', 'admin');
  }, 60_000);
  afterAll(async () => { await ctx?.drop(); });

  /** A class with a Wellhub slot. Returns the session id and slot id. */
  async function listedSession(opts: { startsInMinutes?: number; capacity?: number; booked?: number } = {}) {
    const style = (await db.query(`select id from dance_styles order by sort_order limit 1`)).rows[0].id;
    const { rows } = await db.query(
      `insert into class_sessions (title, style_id, starts_at, ends_at, capacity, booked_count)
       values ('Heels', $1, now() + make_interval(mins => $2), now() + make_interval(mins => $2 + 60), $3, $4) returning id`,
      [style, opts.startsInMinutes ?? 24 * 60, opts.capacity ?? 20, opts.booked ?? 0]);
    const slotId = ++slotSeq;
    await db.query(`insert into wellhub_slots (environment, session_id, wellhub_class_id, wellhub_slot_id, synced_fingerprint, synced_booked, synced_capacity)
      values ('sandbox', $1, 77, $2, '{}', 0, 20)`, [rows[0].id, slotId]);
    return { sessionId: rows[0].id as string, slotId };
  }
  const booked = async (sessionId: string) => (await db.query(`select booked_count from class_sessions where id = $1`, [sessionId])).rows[0].booked_count;
  type R = Record<string, unknown>;
  const request = async (bk: string, slotId: number, userId = '1000000000001') =>
    (await as<{ r: R }>(db, service, `select wellhub_request_booking('sandbox', $1, $2, 77, $3, 'Mike Hightower', $3 || '@mail.com') r`, [bk, slotId, userId]))[0].r;
  const cancel = async (bk: string, late = false) =>
    (await as<{ r: R }>(db, service, `select wellhub_cancel_booking('sandbox', $1, $2) r`, [bk, late]))[0].r;
  const checkin = async (eventId: string, userId: string, atOffsetMinutes = 0) =>
    (await as<{ r: R }>(db, service,
      `select wellhub_record_checkin('sandbox', $1, $2, 'Mike', null, 100003, now() + make_interval(mins => $3)) r`, [eventId, userId, atOffsetMinutes]))[0].r;

  it('a booking request takes a spot; the same request again changes nothing', async () => {
    const { sessionId, slotId } = await listedSession();
    const r = await request('BK_A', slotId);
    expect(r).toMatchObject({ answer: 'RESERVED', reason: null, session_id: sessionId, repeat: false });
    expect(await booked(sessionId)).toBe(1);
    expect(await request('BK_A', slotId)).toMatchObject({ answer: 'RESERVED', repeat: true });
    expect(await booked(sessionId)).toBe(1);
  });

  it('full, cancelled, started, unknown and double bookings are rejected without taking a spot', async () => {
    const full = await listedSession({ capacity: 3, booked: 3 });
    expect(await request('BK_FULL', full.slotId)).toMatchObject({ answer: 'REJECTED', reason: 'class_full' });
    expect(await booked(full.sessionId)).toBe(3);

    const cancelled = await listedSession();
    await db.query(`update class_sessions set status = 'cancelled' where id = $1`, [cancelled.sessionId]);
    expect(await request('BK_CANC', cancelled.slotId)).toMatchObject({ answer: 'REJECTED', reason: 'class_cancelled' });

    const started = await listedSession({ startsInMinutes: -5 });
    expect(await request('BK_LATE', started.slotId)).toMatchObject({ answer: 'REJECTED', reason: 'class_started' });

    expect(await request('BK_NOSLOT', 999_999)).toMatchObject({ answer: 'REJECTED', reason: 'unknown_slot' });

    const twice = await listedSession();
    await request('BK_T1', twice.slotId, '1000000000005');
    expect(await request('BK_T2', twice.slotId, '1000000000005')).toMatchObject({ answer: 'REJECTED', reason: 'already_booked' });
    expect(await booked(twice.sessionId)).toBe(1);
  });

  it('the last spot goes to one booking only, whether member or Wellhub', async () => {
    const { sessionId, slotId } = await listedSession({ capacity: 1 });
    expect((await request('BK_LAST1', slotId, '1000000000002')).answer).toBe('RESERVED');
    expect(await request('BK_LAST2', slotId, '1000000000003')).toMatchObject({ answer: 'REJECTED', reason: 'class_full' });
    expect(await booked(sessionId)).toBe(1);
  });

  it('cancelling (in time or late) gives the spot back, once', async () => {
    const { sessionId, slotId } = await listedSession();
    await request('BK_C1', slotId, '1000000000102'); // own guests: one class a day each
    await request('BK_C2', slotId, '1000000000103');
    expect(await booked(sessionId)).toBe(2);
    expect(await cancel('BK_C1')).toMatchObject({ found: true, status: 'cancelled', repeat: false });
    expect(await cancel('BK_C2', true)).toMatchObject({ status: 'late_cancelled' });
    expect(await cancel('BK_C2', true)).toMatchObject({ repeat: true });
    expect(await booked(sessionId)).toBe(0);
    expect(await cancel('BK_NEVER_SEEN')).toMatchObject({ found: false });
    // A rejected booking never held a spot.
    const full = await listedSession({ capacity: 1, booked: 1 });
    await request('BK_REJ', full.slotId);
    await cancel('BK_REJ');
    expect(await booked(full.sessionId)).toBe(1);
  });

  it('a cancelled class releases its Wellhub spots', async () => {
    const { sessionId, slotId } = await listedSession({ booked: 2 });
    await request('BK_R1', slotId, '1000000000004');
    expect(await booked(sessionId)).toBe(3);
    const [{ n }] = await as<{ n: number }>(db, service, `select wellhub_release_session('sandbox', $1) n`, [sessionId]);
    expect(n).toBe(1);
    expect(await booked(sessionId)).toBe(2);
    const { rows } = await db.query(`select status, holds_spot from wellhub_bookings where booking_number = 'BK_R1'`);
    expect(rows[0]).toEqual({ status: 'cancelled_by_studio', holds_spot: false });
  });

  it('a booking Wellhub never heard back about expires after 15 minutes', async () => {
    const { sessionId, slotId } = await listedSession();
    await request('BK_EXP', slotId, '1000000000006');
    await request('BK_OK', slotId, '1000000000007');
    await db.query(`update wellhub_bookings set requested_at = now() - interval '16 minutes' where booking_number in ('BK_EXP', 'BK_OK')`);
    await db.query(`update wellhub_bookings set answered_at = now() where booking_number = 'BK_OK'`);
    const [{ n }] = await as<{ n: number }>(db, service, `select wellhub_expire_unanswered('sandbox') n`);
    expect(n).toBe(1);
    expect(await booked(sessionId)).toBe(1);
  });

  it('one class a day: a second booking that day is turned down; another day, or after cancelling, is fine', async () => {
    const guest = '1000000000010';
    const at = async (dayOffset: number, hour: number) => {
      const { rows: [{ ts }] } = await db.query(
        `select ((date_trunc('day', now() at time zone 'Europe/Dublin') + make_interval(days => $1, hours => $2)) at time zone 'Europe/Dublin') ts`,
        [dayOffset, hour]);
      const { sessionId, slotId } = await listedSession();
      await db.query(`update class_sessions set starts_at = $2, ends_at = $2::timestamptz + interval '1 hour' where id = $1`, [sessionId, ts]);
      return { sessionId, slotId };
    };
    const first = await at(5, 10), second = await at(5, 19), nextDay = await at(6, 10);
    expect(await request('BK_DAY1', first.slotId, guest)).toMatchObject({ answer: 'RESERVED' });
    expect(await request('BK_DAY2', second.slotId, guest)).toMatchObject({ answer: 'REJECTED', reason: 'one_class_a_day' });
    expect(await booked(second.sessionId)).toBe(0);
    expect(await request('BK_DAY3', nextDay.slotId, guest)).toMatchObject({ answer: 'RESERVED' });
    expect(await request('BK_DAY4', second.slotId, '1000000000011')).toMatchObject({ answer: 'RESERVED' }); // other guests unaffected
    await cancel('BK_DAY1');
    expect(await request('BK_DAY5', second.slotId, guest)).toMatchObject({ answer: 'RESERVED' });
  });

  it('check-in matches the booking for the class running now and marks it attended', async () => {
    const { sessionId, slotId } = await listedSession({ startsInMinutes: 20 });
    await request('BK_IN', slotId, '1000000000008');
    const r = await checkin('ev-in-1', '1000000000008');
    expect(r).toMatchObject({ matched: true, session_id: sessionId, repeat: false });
    expect((await db.query(`select status from wellhub_bookings where booking_number = 'BK_IN'`)).rows[0].status).toBe('attended');
    expect(await checkin('ev-in-1', '1000000000008')).toMatchObject({ matched: true, repeat: true });
    expect(await booked(sessionId)).toBe(1); // still holds the spot
  });

  // The studio runs one class at a time: clear classes earlier tests left running now.
  const clearRunning = () => db.query(`update class_sessions set status = 'cancelled'
    where now() between starts_at - interval '1 hour' and ends_at`);

  it('walk-in: no booking, class running now with room -> takes a spot and is matched', async () => {
    await clearRunning();
    const { sessionId } = await listedSession({ startsInMinutes: -10, capacity: 5, booked: 2 });
    const r = await checkin('ev-walkin', '1000000000009');
    expect(r).toMatchObject({ matched: true, walk_in: true, session_id: sessionId, reason: null });
    expect(await booked(sessionId)).toBe(3);
    const { rows } = await db.query(`select status, holds_spot, walk_in, answered_at is not null answered from wellhub_bookings where id = $1`, [r.booking_id]);
    expect(rows[0]).toEqual({ status: 'attended', holds_spot: true, walk_in: true, answered: true });
    // Wellhub sends it again: same answer, no second spot.
    expect(await checkin('ev-walkin', '1000000000009')).toMatchObject({ matched: true, walk_in: true, repeat: true });
    expect(await booked(sessionId)).toBe(3);
    const [{ ro }] = await as<{ ro: { wellhub: { walk_in: boolean }[] } }>(db, user(admin), `select staff_roster($1) ro`, [sessionId]);
    expect(ro.wellhub).toEqual([expect.objectContaining({ walk_in: true, status: 'attended' })]);
  });

  it('walk-in into a full class, or with nothing running, is recorded but not matched', async () => {
    await clearRunning();
    const { sessionId } = await listedSession({ startsInMinutes: -10, capacity: 2, booked: 2 });
    expect(await checkin('ev-full', '1000000000004')).toMatchObject({ matched: false, walk_in: false, reason: 'class_full' });
    expect(await booked(sessionId)).toBe(2);
    await db.query(`update class_sessions set status = 'cancelled' where id = $1`, [sessionId]);
    // Only classes listed on Wellhub count: a workshop running now is ignored.
    const style = (await db.query(`select id from dance_styles order by sort_order limit 1`)).rows[0].id;
    await db.query(`insert into class_sessions (title, style_id, starts_at, ends_at, capacity, is_special)
      values ('Workshop', $1, now() - interval '5 minutes', now() + interval '55 minutes', 20, true)`, [style]);
    expect(await checkin('ev-nothing', '1000000000005')).toMatchObject({ matched: false, reason: 'no_class' });
    const { rows } = await db.query(`select unmatched_reason from wellhub_checkins where event_id = 'ev-nothing'`);
    expect(rows[0].unmatched_reason).toBe('no_class');
    await db.query(`delete from class_sessions where title = 'Workshop'`);
  });

  it('walk-in after already coming to a class today gets no spot', async () => {
    await clearRunning();
    const guest = '1000000000012';
    // Came to a class earlier today (checked in).
    const earlier = await listedSession({ startsInMinutes: -5 });
    await db.query(`update class_sessions set starts_at = date_trunc('day', now()) + interval '1 minute', ends_at = date_trunc('day', now()) + interval '2 minutes' where id = $1`, [earlier.sessionId]);
    await db.query(`insert into wellhub_bookings (environment, booking_number, session_id, wellhub_slot_id, wellhub_class_id, wellhub_user_id, status, holds_spot, answer)
      values ('sandbox', 'BK_EARLIER', $1, $2, 77, $3, 'attended', true, 'RESERVED')`, [earlier.sessionId, earlier.slotId, guest]);
    const now = await listedSession({ startsInMinutes: -10, capacity: 5, booked: 1 });
    expect(await checkin('ev-second', guest)).toMatchObject({ matched: false, walk_in: false, reason: 'one_class_a_day' });
    expect(await booked(now.sessionId)).toBe(1);
    await db.query(`update class_sessions set status = 'cancelled' where id = $1`, [now.sessionId]);
  });

  it('members and staff cannot call the Wellhub functions or read its tables; admins can read', async () => {
    const member = await createUser(db, 'WellhubNosy');
    await expect(as(db, user(member), `select wellhub_request_booking('sandbox', 'BK_X', 1, 1, '1', null, null)`)).rejects.toThrow(/permission denied/);
    await expect(as(db, user(member), `select wellhub_cancel_booking('sandbox', 'BK_A', false)`)).rejects.toThrow(/permission denied/);
    expect(await as(db, user(member), `select * from wellhub_bookings`)).toEqual([]);
    expect((await as(db, user(admin), `select * from wellhub_bookings`)).length).toBeGreaterThan(0);
  });

  it('the class list shows Wellhub guests holding a spot', async () => {
    const { sessionId, slotId } = await listedSession();
    await request('BK_LIST', slotId, '1000000000101'); // own guests: one class a day each
    await request('BK_GONE', slotId, '1000000000104');
    await cancel('BK_GONE');
    const [{ r }] = await as<{ r: { booked_count: number; wellhub: { full_name: string; status: string }[] } }>(db, user(admin), `select staff_roster($1) r`, [sessionId]);
    expect(r.booked_count).toBe(1);
    expect(r.wellhub).toEqual([expect.objectContaining({ full_name: 'Mike Hightower', status: 'reserved' })]);
  });
  // ---- Staff actions ----------------------------------------------------------------------------
  async function instructorFor(sessionId: string) {
    const uid = await createUser(db, `Teacher${Math.floor(Math.random() * 1e6)}`, 'instructor');
    await db.query(`update profiles set date_of_birth = '1990-01-01' where id = $1`, [uid]);
    const { rows } = await db.query(`insert into instructors (full_name, profile_id) values ('T', $1) returning id`, [uid]);
    await db.query(`update class_sessions set instructor_id = $2 where id = $1`, [sessionId, rows[0].id]);
    return uid;
  }
  const bookingId = async (bk: string) => (await db.query(`select id from wellhub_bookings where booking_number = $1`, [bk])).rows[0].id as string;

  it('their teacher checks a Wellhub guest in by hand, and can undo it; others cannot', async () => {
    await clearRunning();
    const { sessionId, slotId } = await listedSession({ startsInMinutes: 10 });
    await request('BK_HAND', slotId, '1000000000001');
    const id = await bookingId('BK_HAND');
    const teacher = await instructorFor(sessionId);
    const stranger = await createUser(db, 'OtherTeacher', 'instructor');
    await db.query(`update profiles set date_of_birth = '1990-01-01' where id = $1`, [stranger]);
    await expect(as(db, user(stranger), `select wellhub_staff_checkin($1)`, [id])).rejects.toThrow('forbidden');
    const [{ r }] = await as<{ r: { checkin_id: string; wellhub_user_id: string } }>(db, user(teacher), `select wellhub_staff_checkin($1) r`, [id]);
    expect(r.wellhub_user_id).toBe('1000000000001');
    await expect(as(db, user(teacher), `select wellhub_staff_checkin($1)`, [id])).rejects.toThrow('already_checked_in');
    const [{ ro }] = await as<{ ro: { wellhub: { manual: boolean; confirmed: boolean; status: string }[] } }>(db, user(teacher), `select staff_roster($1) ro`, [sessionId]);
    expect(ro.wellhub[0]).toMatchObject({ status: 'attended', manual: true, confirmed: false });
    await as(db, user(teacher), `select wellhub_staff_undo_checkin($1)`, [id]);
    expect((await db.query(`select status from wellhub_bookings where id = $1`, [id])).rows[0].status).toBe('reserved');
    expect((await db.query(`select count(*)::int n from wellhub_checkins where booking_id = $1`, [id])).rows[0].n).toBe(0);
  });

  it('a check-in Wellhub confirmed cannot be undone; too early is refused', async () => {
    await clearRunning();
    const { sessionId, slotId } = await listedSession({ startsInMinutes: 10 });
    await request('BK_CONF', slotId, '1000000000002');
    const id = await bookingId('BK_CONF');
    const teacher = await instructorFor(sessionId);
    const [{ r }] = await as<{ r: { checkin_id: string } }>(db, user(teacher), `select wellhub_staff_checkin($1) r`, [id]);
    await db.query(`update wellhub_checkins set validated_at = now() where id = $1`, [r.checkin_id]);
    await expect(as(db, user(teacher), `select wellhub_staff_undo_checkin($1)`, [id])).rejects.toThrow('already_confirmed_by_wellhub');
    const later = await listedSession({ startsInMinutes: 5 * 60 });
    await request('BK_FUTURE', later.slotId, '1000000000003');
    await expect(as(db, user(admin), `select wellhub_staff_checkin($1)`, [await bookingId('BK_FUTURE')])).rejects.toThrow('too_early_to_check_in');
  });

  it('only admins can cancel a Wellhub booking; applying it frees the spot once', async () => {
    const { sessionId, slotId } = await listedSession();
    await request('BK_ADMINCANCEL', slotId, '1000000000004');
    const id = await bookingId('BK_ADMINCANCEL');
    const teacher = await instructorFor(sessionId);
    await expect(as(db, user(teacher), `select wellhub_admin_cancel_prepare($1)`, [id])).rejects.toThrow('forbidden');
    const [{ p }] = await as<{ p: { booking_number: string } }>(db, user(admin), `select wellhub_admin_cancel_prepare($1) p`, [id]);
    expect(p.booking_number).toBe('BK_ADMINCANCEL');
    await expect(as(db, user(admin), `select wellhub_admin_cancel_apply($1, $2, 'x')`, [id, admin])).rejects.toThrow(/permission denied/);
    expect(await booked(sessionId)).toBe(1);
    await as(db, service, `select wellhub_admin_cancel_apply($1, $2, 'Studio closed')`, [id, admin]);
    await as(db, service, `select wellhub_admin_cancel_apply($1, $2, 'Studio closed')`, [id, admin]);
    expect(await booked(sessionId)).toBe(0);
    const { rows } = await db.query(`select status, cancel_reason, cancelled_by from wellhub_bookings where id = $1`, [id]);
    expect(rows[0]).toEqual({ status: 'cancelled_by_studio', cancel_reason: 'Studio closed', cancelled_by: admin });
  });

  // ---- Report -----------------------------------------------------------------------------------
  it('the report counts bookings, outcomes, users, conversions and (for finance) money', async () => {
    await db.query(`delete from wellhub_checkins; delete from wellhub_bookings`);
    await clearRunning();
    const past = await listedSession({ startsInMinutes: -120 }); // ended an hour ago
    const now = await listedSession({ startsInMinutes: -10 });
    await db.query(`update class_sessions set starts_at = now() + interval '1 minute', ends_at = now() + interval '61 minutes' where id = $1`, [past.sessionId]);
    await request('RP_1', past.slotId, '1000000000001');          // will attend
    await request('RP_2', past.slotId, '1000000000002');          // no-show
    await request('RP_3', past.slotId, '1000000000003');
    await cancel('RP_3', true);                                    // late cancel
    await db.query(`update class_sessions set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where id = $1`, [past.sessionId]);
    await db.query(`update wellhub_bookings set status = 'attended', checked_in_at = now() - interval '110 minutes' where booking_number = 'RP_1'`);
    await db.query(`insert into wellhub_checkins (environment, event_id, wellhub_user_id, full_name, email, checked_in_at, booking_id, session_id, validated_at)
      select 'sandbox', 'rp-ev-1', wellhub_user_id, full_name, email, checked_in_at, id, session_id, now() from wellhub_bookings where booking_number = 'RP_1'`);
    const w = await checkin('rp-walk', '1000000000005');           // walk-in into the class running now
    expect(w).toMatchObject({ walk_in: true, session_id: now.sessionId });
    await db.query(`update wellhub_checkins set validated_at = now() where event_id = 'rp-walk'`);
    const full = await listedSession({ capacity: 1, booked: 1 });
    await request('RP_FULL', full.slotId, '1000000000006');        // rejected: full

    // Mike also became a Drop member after his first Wellhub visit.
    const member = await createUser(db, 'MikeMember');
    await db.query(`update profiles set email = '1000000000001@MAIL.com' where id = $1`, [member]);
    const plan = (await db.query(`select id from membership_plans limit 1`)).rows[0].id;
    await db.query(`insert into payments (user_id, plan_id, plan_snapshot, amount_cents, provider, status, idempotency_key, kind)
      values ($1, $2, '{}', 9000, 'square', 'succeeded', 'k-mike', 'membership')`, [member, plan]);

    await as(db, user(admin), `select admin_set_wellhub_rate(current_date - 30, 850, 'Contract 2026')`);
    const today = (await db.query(`select public._local_date(now()) d`)).rows[0].d;
    const from = new Date(today.getTime() - 86400000).toISOString().slice(0, 10);
    const to = new Date(today.getTime() + 2 * 86400000).toISOString().slice(0, 10);
    type Rep = { summary: Record<string, unknown>; users: Record<string, unknown>[]; finance: Record<string, number> | null; by_style: unknown[]; classes: unknown[]; by_month: Record<string, unknown>[]; attention: Record<string, unknown> };
    const [{ r }] = await as<{ r: Rep }>(db, user(admin), `select admin_wellhub_report($1, $2, 'sandbox') r`, [from, to]);
    expect(r.summary).toMatchObject({
      requests: 4, accepted: 3, rejected: 1, rejected_reasons: { class_full: 1 }, late_cancelled: 1, attended: 2, walk_ins: 1,
      no_shows: 1, unique_users: 5, already_members: 1, became_members: 1, visits: 2, visits_confirmed: 2, returning_users: 0,
    });
    expect(r.finance).toMatchObject({ estimated_cents: 1700, visits_without_rate: 0, converted_spend_cents: 9000 });
    const mike = r.users.find((u) => u.wellhub_user_id === '1000000000001')!;
    expect(mike).toMatchObject({ visits: 1, became_member: true, email: '1000000000001@mail.com', spent_after_cents: 9000 });
    expect(r.classes.length).toBeGreaterThanOrEqual(2);
    expect(r.by_style.length).toBeGreaterThan(0);
    expect(r.by_month.some((m) => m.estimated_cents === 1700)).toBe(true);
    expect(r.attention).toHaveProperty('slots_listed');

    // A manager (admin without finance) sees the counts but no money, emails or Drop accounts.
    const manager = await createUser(db, 'Manager', 'admin');
    await db.query(`update profiles set finance_access = false where id = $1`, [manager]);
    const [{ r: m }] = await as<{ r: Rep }>(db, user(manager), `select admin_wellhub_report($1, $2, 'sandbox') r`, [from, to]);
    expect(m.summary.attended).toBe(2);
    expect(m.finance).toBeNull();
    expect(m.users.find((u) => u.wellhub_user_id === '1000000000001')).not.toHaveProperty('email');
    expect(m.users.find((u) => u.wellhub_user_id === '1000000000001')).not.toHaveProperty('spent_after_cents');
    expect(m.by_month.every((x) => x.estimated_cents === null && x.payout_cents === null)).toBe(true);
    await expect(as(db, user(manager), `select admin_set_wellhub_rate(current_date, 900)`)).rejects.toThrow('finance_only');
    expect(await as(db, user(manager), `select * from wellhub_rates`)).toEqual([]);

    // Members can't run it.
    const nosy = await createUser(db, 'ReportNosy');
    await expect(as(db, user(nosy), `select admin_wellhub_report($1, $2, 'sandbox')`, [from, to])).rejects.toThrow('forbidden');
  });

  it('payouts are recorded per month by finance admins', async () => {
    await as(db, user(admin), `select admin_set_wellhub_payout('2027-01-15', 125000, 147, 'January statement')`);
    expect((await db.query(`select month::text, amount_cents, visits_paid from wellhub_payouts`)).rows).toEqual([{ month: '2027-01-01', amount_cents: 125000, visits_paid: 147 }]);
    await as(db, user(admin), `select admin_set_wellhub_payout('2027-01-01', null)`);
    expect((await db.query(`select count(*)::int n from wellhub_payouts`)).rows[0].n).toBe(0);
  });

  // ---- Keeping data -----------------------------------------------------------------------------
  it('clean-up: raw messages after 90 days, names and emails after 12 months, everything after 6 years', async () => {
    await db.query(`insert into wellhub_events (environment, event_id, event_type, payload, received_at) values
      ('sandbox', 'old-ev', 'checkin', '{}', now() - interval '91 days'), ('sandbox', 'new-ev', 'checkin', '{}', now())`);
    await db.query(`insert into wellhub_checkins (environment, event_id, wellhub_user_id, full_name, email, checked_in_at) values
      ('sandbox', 'c-13m', '1', 'Old Name', 'old@mail.com', now() - interval '13 months'),
      ('sandbox', 'c-7y', '2', 'Ancient', null, now() - interval '7 years'),
      ('sandbox', 'c-new', '3', 'Recent', 'new@mail.com', now())`);
    await db.query(`insert into wellhub_bookings (environment, booking_number, wellhub_slot_id, wellhub_user_id, full_name, email, status, answer, requested_at)
      values ('sandbox', 'OLD_BK', 1, '1', 'Old Name', 'old@mail.com', 'cancelled', 'RESERVED', now() - interval '13 months')`);
    const [{ r }] = await as<{ r: Record<string, number> }>(db, service, `select wellhub_cleanup() r`).catch(async () =>
      (await db.query(`select wellhub_cleanup() r`)).rows);
    expect(r.events).toBeGreaterThanOrEqual(1);
    const rows = (await db.query(`select event_id, full_name, email from wellhub_checkins where event_id like 'c-%' order by event_id`)).rows;
    expect(rows).toEqual([{ event_id: 'c-13m', full_name: null, email: null }, { event_id: 'c-new', full_name: 'Recent', email: 'new@mail.com' }]);
    expect((await db.query(`select full_name, email from wellhub_bookings where booking_number = 'OLD_BK'`)).rows[0]).toEqual({ full_name: null, email: null });
    expect((await db.query(`select event_id from wellhub_events where event_id in ('old-ev', 'new-ev')`)).rows).toEqual([{ event_id: 'new-ev' }]);
  });

  // ---- Alerts to the owner ------------------------------------------------------------------------
  it('alerts the owner about unanswered bookings, a stopped sync and unconfirmed visits (live only, once)', async () => {
    const alerts = async () => (await db.query(`select payload->>'problem' p, dedupe_key k from notification_outbox
      where kind = 'wellhub_alert' and user_id = $1 order by id`, [admin])).rows as { p: string; k: string }[];
    const run = async () => (await as<{ n: number }>(db, service, `select wellhub_alerts() n`))[0].n;
    expect(await run()).toBe(0);

    // Test (sandbox) problems never alert.
    await db.query(`insert into wellhub_bookings (environment, booking_number, wellhub_slot_id, wellhub_user_id, full_name, status, answer, requested_at)
      values ('sandbox', 'SB_UNANSWERED', 1, '1', 'Sandbox Sam', 'reserved', 'RESERVED', now() - interval '10 minutes')`);
    await run();
    expect(await alerts()).toEqual([]);

    await db.query(`insert into wellhub_bookings (environment, booking_number, wellhub_slot_id, wellhub_user_id, full_name, status, answer, requested_at, answer_error)
      values ('production', 'LIVE_UNANSWERED', 1, '1', 'Live Lee', 'reserved', 'RESERVED', now() - interval '10 minutes', '503: down'),
             ('production', 'LIVE_RECENT', 1, '2', 'Just Now', 'reserved', 'RESERVED', now() - interval '1 minute', null)`);
    await as(db, service, `select wellhub_sync_ran('production', false, '403: no')`);
    await db.query(`update wellhub_status set last_run_at = now() - interval '2 hours' where environment = 'production'`);
    await db.query(`insert into wellhub_checkins (environment, event_id, wellhub_user_id, full_name, checked_in_at, booking_id, created_at, manual)
      select 'production', 'manual-live', '3', 'Staff Only', now() - interval '3 hours', id, now() - interval '3 hours', true
      from wellhub_bookings where booking_number = 'LIVE_UNANSWERED'`);
    await run();
    await run(); // again: nothing new
    const got = await alerts();
    expect(got.map((a) => a.p).sort()).toEqual(['answer_failed', 'daily', 'sync_stopped']);
    expect(got.find((a) => a.p === 'answer_failed')!.k).toMatch(/^wellhub_answer:/);

    // A sync that works clears the problem.
    await as(db, service, `select wellhub_sync_ran('production', true)`);
    const st = (await db.query(`select last_ok_at is not null ok, last_error from wellhub_status where environment = 'production'`)).rows[0];
    expect(st).toEqual({ ok: true, last_error: null });
  });

  it('Thamires only talks about Wellhub once classes are listed on live Wellhub', async () => {
    const said = async () => (await as<{ w: string }>(db, service, `select assistant_knowledge()->>'wellhub' w`))[0].w;
    expect(await said()).toContain('does not take Wellhub');
    const { sessionId } = await listedSession(); // a sandbox listing doesn't count
    expect(await said()).toContain('does not take Wellhub');
    await db.query(`insert into wellhub_slots (environment, session_id, wellhub_class_id, wellhub_slot_id, synced_fingerprint, synced_booked, synced_capacity)
      values ('production', $1, 77, 555001, '{}', 0, 20)`, [sessionId]);
    const w = await said();
    expect(w).toContain('book Drop classes in the Wellhub app');
    expect(w).toContain('up to 21 days ahead');
    expect(w).toContain('one Drop class a day');
    expect(w).toContain('https://www.dropstudios.ie/wellhub');
    await db.query(`delete from wellhub_slots where wellhub_slot_id = 555001`);
  });
});
