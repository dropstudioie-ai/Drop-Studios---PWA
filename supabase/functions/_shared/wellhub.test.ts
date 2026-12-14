// deno test --allow-env _shared/wellhub.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  answerBody, classBody, gymCancelStatus, storablePayload, createdId, eventTime, localIso, parseWellhubDate, parseWellhubEvent, planSync, slotBody, slotFingerprint,
  verifyWellhubSignature, wellhubApi, wellhubConfig, wellhubSignature,
  type SessionRow, type SlotMapping, type StyleRow,
} from './wellhub.ts';

Deno.test('signature: HMAC-SHA1 of the raw body, hex', async () => {
  const body = '{"event_type":"booking-requested","event_data":{"slot":{"id":1}}}';
  // printf '%s' "$body" | openssl dgst -sha1 -hmac test-secret
  assertEquals(await wellhubSignature('test-secret', body), 'eaaf898bbdb33c4fd51ae6494bb627e320b3000b');
  assert(await verifyWellhubSignature('test-secret', body, 'eaaf898bbdb33c4fd51ae6494bb627e320b3000b'));
  assert(await verifyWellhubSignature('test-secret', body, 'EAAF898BBDB33C4FD51AE6494BB627E320B3000B'), 'upper-case hex');
  assert(!(await verifyWellhubSignature('test-secret', body + ' ', 'eaaf898bbdb33c4fd51ae6494bb627e320b3000b')), 'tampered body');
  assert(!(await verifyWellhubSignature('other', body, 'eaaf898bbdb33c4fd51ae6494bb627e320b3000b')), 'wrong secret');
  assert(!(await verifyWellhubSignature('test-secret', body, null)), 'no header');
  assert(!(await verifyWellhubSignature('', body, 'eaaf898bbdb33c4fd51ae6494bb627e320b3000b')), 'no secret configured');
});

Deno.test('config: needs a gym and a token; sandbox unless production is set', () => {
  const env = (o: Record<string, string>) => (k: string) => o[k];
  assertEquals(wellhubConfig(env({})), null);
  assertEquals(wellhubConfig(env({ WELLHUB_GYM_ID: '891' })), null);
  const c = wellhubConfig(env({ WELLHUB_GYM_ID: '891', WELLHUB_API_TOKEN: 't' }))!;
  assertEquals([c.environment, c.baseUrl, c.gymId, c.productId], ['sandbox', 'https://apitesting.partners.gympass.com', 891, null]);
  const p = wellhubConfig(env({ WELLHUB_GYM_ID: '5', WELLHUB_API_TOKEN: 't', WELLHUB_ENV: 'production', WELLHUB_PRODUCT_ID: '42' }))!;
  assertEquals([p.environment, p.baseUrl, p.productId], ['production', 'https://api.partners.gympass.com', 42]);
});

// Payloads as Wellhub's simulation endpoints return them.
const requested = {
  event_data: {
    user: { unique_token: '1000000000002', name: 'Thomas Patrick', email: 'thomas@mail.com', phone_number: '+19415693005' },
    slot: { id: 9325, gym_id: 891, class_id: 8268, booking_number: 'BK_HEQYZMK' },
    timestamp: 1664461204015, event_id: '45b4b8a4-f2f3-4b33-adf0-504c33f27642',
  },
  event_type: 'booking-requested',
};

Deno.test('events: booking requested', () => {
  const e = parseWellhubEvent(requested);
  assertEquals(e.kind, 'booking_requested');
  if (e.kind !== 'booking_requested') return;
  assertEquals([e.eventId, e.gymId, e.bookingNumber, e.slotId, e.classId], ['45b4b8a4-f2f3-4b33-adf0-504c33f27642', 891, 'BK_HEQYZMK', 9325, 8268]);
  assertEquals(e.user, { id: '1000000000002', name: 'Thomas Patrick', email: 'thomas@mail.com' });
  assertEquals(e.at.toISOString(), '2022-09-29T14:20:04.015Z');
});

Deno.test('events: cancelled and late cancelled', () => {
  const c = parseWellhubEvent({ ...requested, event_type: 'booking-canceled' });
  assertEquals(c.kind === 'booking_cancelled' && c.late, false);
  const l = parseWellhubEvent({ ...requested, event_type: 'booking-late-canceled' });
  assertEquals(l.kind === 'booking_cancelled' && l.late, true);
  const dotted = parseWellhubEvent({ ...requested, event_type: 'booking.LateCancelation' });
  assertEquals(dotted.kind === 'booking_cancelled' && dotted.late, true);
});

Deno.test('events: check-in (seconds timestamp, no event id)', () => {
  const e = parseWellhubEvent({
    event_type: 'checkin',
    event_data: {
      user: { unique_token: '1000000000003', first_name: 'Patty', last_name: 'Cork', email: 'patty@mail.com' },
      location: { lat: 53.3, lon: -6.2 },
      gym: { id: 891, title: 'Drop Studios', product: { id: 100003, description: 'Dance' } },
      timestamp: 1666629613,
    },
  });
  assertEquals(e.kind, 'checkin');
  if (e.kind !== 'checkin') return;
  assertEquals([e.gymId, e.productId, e.bookingNumber, e.user.name], [891, 100003, null, 'Patty Cork']);
  assertEquals(e.at.toISOString(), '2022-10-24T16:40:13.000Z');
  assertEquals(e.eventId, 'checkin:1000000000003:1666629613:');
});

Deno.test('events: unknown or incomplete payloads are ignored, never thrown', () => {
  assertEquals(parseWellhubEvent({ event_type: 'something-else' }).kind, 'unknown');
  assertEquals(parseWellhubEvent({ event_type: 'booking-requested', event_data: {} }).kind, 'unknown');
  assertEquals(parseWellhubEvent(null).kind, 'unknown');
  assertEquals(eventTime('x', new Date(0)).getTime(), 0);
});

Deno.test('local times carry the Dublin offset (winter and summer)', () => {
  assertEquals(localIso(new Date('2026-12-08T18:30:00Z'), 'Europe/Dublin'), '2026-12-08T18:30:00+00:00');
  assertEquals(localIso(new Date('2027-06-08T17:30:00Z'), 'Europe/Dublin'), '2027-06-08T18:30:00+01:00');
  assertEquals(parseWellhubDate('2021-03-09T07:00:00Z[UTC]').toISOString(), '2021-03-09T07:00:00.000Z');
});

const heels: StyleRow = { id: 'st-heels', name: 'Heels', slug: 'heels', description: 'Heels choreography.' };
const rules = { timezone: 'Europe/Dublin', bookingWindowDays: 21, cancellationCutoffMinutes: 30 };
const session = (o: Partial<SessionRow> = {}): SessionRow => ({
  id: 's1', style_id: 'st-heels', title: 'Heels', starts_at: '2026-12-14T20:00:00Z', ends_at: '2026-12-14T21:30:00Z',
  capacity: 30, booked_count: 4, room: 'Ground Floor Studio', status: 'scheduled', is_special: false, instructor_name: 'Talita Lima', ...o,
});

Deno.test('slot body: local times, booking window, cancellation cutoff, counts', () => {
  assertEquals(slotBody(session(), 100003, rules), {
    occur_date: '2026-12-14T20:00:00+00:00', status: 1, room: 'Ground Floor Studio', length_in_minutes: 90,
    total_capacity: 30, total_booked: 4, product_id: 100003,
    booking_window: { opens_at: '2026-11-23T20:00:00+00:00', closes_at: '2026-12-14T20:00:00+00:00' },
    cancellable_until: '2026-12-14T19:30:00+00:00',
    instructors: [{ name: 'Talita Lima', substitute: false }],
  });
  assertEquals(slotBody(session({ booked_count: 33 }), 1, rules).total_booked, 30, 'never more booked than capacity');
  assertEquals(classBody(heels, 7).reference, 'heels');
  assertEquals(classBody({ ...heels, description: null }, 7).description, 'Heels dance class at Drop Studios.');
});

const now = new Date('2026-12-08T12:00:00Z');
const base = { now, productId: 100003, rules, styles: [heels] };
const mapping = (o: Partial<SlotMapping> = {}): SlotMapping => {
  const body = slotBody(session(), 100003, rules);
  return { id: 1, session_id: 's1', wellhub_class_id: 77, wellhub_slot_id: 900, synced_fingerprint: slotFingerprint(body),
    synced_booked: 4, synced_capacity: 30, ...o };
};
const heelsClass = { style_id: 'st-heels', wellhub_class_id: 77, synced_fingerprint: JSON.stringify(classBody(heels, 100003)) };

Deno.test('plan: new class and slot', () => {
  const ops = planSync({ ...base, sessions: [session()], classes: [], slots: [] });
  assertEquals(ops.map((o) => o.op), ['create_class', 'create_slot']);
});

Deno.test('plan: nothing to do when in step', () => {
  assertEquals(planSync({ ...base, sessions: [session()], classes: [heelsClass], slots: [mapping()] }), []);
});

Deno.test('plan: bookings changed -> PATCH counts only', () => {
  const ops = planSync({ ...base, sessions: [session({ booked_count: 9 })], classes: [heelsClass], slots: [mapping()] });
  assertEquals(ops.length, 1);
  assert(ops[0].op === 'patch_slot' && ops[0].total_booked === 9 && ops[0].total_capacity === 30);
});

Deno.test('plan: time, teacher or room changed -> PUT the slot', () => {
  const ops = planSync({ ...base, sessions: [session({ instructor_name: 'Cover Teacher' })], classes: [heelsClass], slots: [mapping()] });
  assertEquals(ops.map((o) => o.op), ['update_slot']);
});

Deno.test('plan: cancelled class or workshop -> delete the slot; past slots are left alone', () => {
  assertEquals(planSync({ ...base, sessions: [session({ status: 'cancelled' })], classes: [heelsClass], slots: [mapping()] }).map((o) => o.op), ['delete_slot']);
  assertEquals(planSync({ ...base, sessions: [session({ is_special: true })], classes: [heelsClass], slots: [mapping()] }).map((o) => o.op), ['delete_slot']);
  assertEquals(planSync({ ...base, sessions: [], classes: [heelsClass], slots: [mapping({ session_id: null })] }).map((o) => o.op), ['delete_slot']);
  const past = session({ starts_at: '2026-12-08T10:00:00Z', ends_at: '2026-12-08T11:00:00Z', status: 'cancelled' });
  assertEquals(planSync({ ...base, sessions: [past], classes: [heelsClass], slots: [mapping()] }), []);
});

Deno.test('plan: workshops and cancelled classes are never listed', () => {
  assertEquals(planSync({ ...base, sessions: [session({ is_special: true }), session({ id: 's2', status: 'cancelled' })], classes: [], slots: [] }), []);
});

Deno.test('plan: style renamed -> update the class', () => {
  const ops = planSync({ ...base, styles: [{ ...heels, name: 'Heels Choreo' }], sessions: [session()], classes: [heelsClass], slots: [mapping()] });
  assertEquals(ops.map((o) => o.op), ['update_class']);
});

Deno.test('created ids from the shapes Wellhub returns', () => {
  assertEquals(createdId({ classes: [{ id: 8268, name: 'x' }] }), 8268);
  assertEquals(createdId({ results: [{ id: 5 }] }), 5);
  assertEquals(createdId({ id: 3 }), 3);
  assertEquals(createdId({ results: { id: 4 } }), 4);
  assertEquals(createdId({}), null);
});

Deno.test('checkin-booking-occurred: booking number from event_data.booking', () => {
  const e = parseWellhubEvent({
    event_type: 'checkin-booking-occurred',
    event_data: {
      booking: { booking_number: 'BK_ABC' }, user: { unique_token: '1000000000004' },
      gym: { id: 891, title: 'Drop', product: { id: 77 } }, timestamp: 1666629613, expires_at: 1666630813,
    },
  });
  assertEquals(e.kind, 'checkin');
  if (e.kind !== 'checkin') return;
  assertEquals(e.bookingNumber, 'BK_ABC');
  assertEquals(e.productId, 77);
  assertEquals(e.gymId, 891);
});

Deno.test('booking answers', () => {
  assertEquals(answerBody('RESERVED'), { status: 'RESERVED' });
  assertEquals(answerBody('REJECTED', 'class_full'), { status: 'REJECTED', reason: 'Class is full', reason_category: 'CLASS_IS_FULL' });
  assertEquals(answerBody('REJECTED', 'class_cancelled'), { status: 'REJECTED', reason: 'Class was cancelled', reason_category: 'CLASS_HAS_BEEN_CANCELED' });
  assertEquals(answerBody('REJECTED', 'class_started').reason_category, 'CHECK_IN_AND_CANCELATION_WINDOWS_CLOSED');
  assertEquals(answerBody('REJECTED', 'already_booked').reason_category, 'USER_IS_ALREADY_BOOKED');
  assertEquals(answerBody('REJECTED', 'unknown_slot').reason_category, 'CLASS_NOT_FOUND');
  assertEquals(answerBody('REJECTED', 'one_class_a_day'), { status: 'REJECTED', reason: 'One class a day with Wellhub at Drop', reason_category: 'USAGE_RESTRICTION' });
  assertEquals(answerBody('REJECTED', 'something_else').reason_category, 'GENERAL_ERROR');
});

Deno.test('API client: paths, headers and bodies', async () => {
  const calls: { method: string; url: string; headers: Record<string, string>; body: unknown }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ method: init.method!, url, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : null });
    if (url.endsWith('/classes') && init.method === 'POST') return new Response(JSON.stringify({ classes: [{ id: 11 }] }));
    if (url.endsWith('/slots') && init.method === 'POST') return new Response(JSON.stringify({ results: [{ id: 22 }] }));
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  const api = wellhubApi({ environment: 'sandbox', baseUrl: 'https://w.test', gymId: 891, token: 'tok', productId: 1 }, fake);
  assertEquals(await api.createClass(classBody(heels, 1)), 11);
  assertEquals(await api.createSlot(11, slotBody(session(), 1, rules)), 22);
  await api.patchSlot(11, 22, { total_booked: 3, total_capacity: 30 });
  await api.answerBooking('BK_1', 'RESERVED');
  await api.validateCheckin('1000000000001');
  assertEquals(calls.map((c) => `${c.method} ${c.url}`), [
    'POST https://w.test/booking/v1/gyms/891/classes',
    'POST https://w.test/booking/v1/gyms/891/classes/11/slots',
    'PATCH https://w.test/booking/v1/gyms/891/classes/11/slots/22',
    'PATCH https://w.test/booking/v2/gyms/891/bookings/BK_1',
    'POST https://w.test/access/v1/validate',
  ]);
  assertEquals(calls[0].body, { classes: [classBody(heels, 1)] });
  assertEquals(calls[3].body, { status: 'RESERVED' });
  assertEquals(calls[4].body, { gympass_id: '1000000000001' });
  assertEquals(calls[4].headers['X-Gym-Id'], '891');
  assertEquals(calls[0].headers.Authorization, 'Bearer tok');
});

Deno.test('stored webhook messages leave out location and phone number', () => {
  const stored = storablePayload({
    event_type: 'checkin',
    event_data: { user: { unique_token: '1', first_name: 'P', phone_number: '447889123456' }, location: { lat: 53.3, lon: -6.2 }, timestamp: 1 },
  }) as { event_data: Record<string, unknown> & { user: Record<string, unknown> } };
  assertEquals(stored.event_data.location, undefined);
  assertEquals(stored.event_data.user, { unique_token: '1', first_name: 'P' });
  assertEquals(stored.event_data.timestamp, 1);
  assertEquals(storablePayload(null), null);
});

Deno.test('studio cancellation: PATCH v2 booking with the gym-cancel status (overridable)', async () => {
  assertEquals(gymCancelStatus(() => undefined), 'CANCELLED_BY_GYM');
  assertEquals(gymCancelStatus(() => '5'), 5);
  assertEquals(gymCancelStatus(() => 'CANCELLED_BY_GYM'), 'CANCELLED_BY_GYM');
  let seen: { url: string; body: unknown } | null = null;
  const fake = (async (url: string, init: RequestInit) => {
    seen = { url, body: JSON.parse(init.body as string) };
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  await wellhubApi({ environment: 'sandbox', baseUrl: 'https://w.test', gymId: 891, token: 't', productId: 1 }, fake)
    .cancelBookingByGym('BK_9', 'Teacher ill');
  assertEquals(seen!.url, 'https://w.test/booking/v2/gyms/891/bookings/BK_9');
  assertEquals((seen!.body as { reason: string }).reason, 'Teacher ill');
  assertEquals((seen!.body as { status: unknown }).status, 'CANCELLED_BY_GYM');
});
