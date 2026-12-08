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
    (await as<{ r: R }>(db, service, `select wellhub_request_booking('sandbox', $1, $2, 77, $3, 'Mike Hightower', 'mike@mail.com') r`, [bk, slotId, userId]))[0].r;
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
    await request('BK_C1', slotId, '1000000000002');
    await request('BK_C2', slotId, '1000000000003');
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

  it('check-in matches the booking for the class running now and marks it attended', async () => {
    const { sessionId, slotId } = await listedSession({ startsInMinutes: 20 });
    await request('BK_IN', slotId, '1000000000008');
    const r = await checkin('ev-in-1', '1000000000008');
    expect(r).toMatchObject({ matched: true, session_id: sessionId, repeat: false });
    expect((await db.query(`select status from wellhub_bookings where booking_number = 'BK_IN'`)).rows[0].status).toBe('attended');
    expect(await checkin('ev-in-1', '1000000000008')).toMatchObject({ matched: true, repeat: true });
    expect(await booked(sessionId)).toBe(1); // still holds the spot
  });

  it('check-in without a booking, or too early, is recorded but not matched', async () => {
    expect(await checkin('ev-walkin', '1000000000009')).toMatchObject({ matched: false, booking_id: null });
    const { slotId } = await listedSession({ startsInMinutes: 3 * 60 });
    await request('BK_EARLY', slotId, '1000000000010');
    expect(await checkin('ev-early', '1000000000010')).toMatchObject({ matched: false });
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
    await request('BK_LIST', slotId, '1000000000001');
    await request('BK_GONE', slotId, '1000000000002');
    await cancel('BK_GONE');
    const [{ r }] = await as<{ r: { booked_count: number; wellhub: { full_name: string; status: string }[] } }>(db, user(admin), `select staff_roster($1) r`, [sessionId]);
    expect(r.booked_count).toBe(1);
    expect(r.wellhub).toEqual([expect.objectContaining({ full_name: 'Mike Hightower', status: 'reserved' })]);
  });
});
