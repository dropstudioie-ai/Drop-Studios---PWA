// Wellhub webhooks: booking requested, booking cancelled (in time or late), and check-in.
// Deploy with --no-verify-jwt; authenticity comes from X-Gympass-Signature (HMAC-SHA1 of the raw body
// with WELLHUB_WEBHOOK_SECRET). Each event is handled once (Wellhub retries until it gets a 2xx).
//
// Booking requested: take a spot if there is one, then answer Wellhub (RESERVED or REJECTED) straight
// away. Wellhub rejects the booking itself if it has no answer within 15 minutes; wellhub-sync retries
// any answer that didn't get through and gives the spot back if it never did.
// Check-in: matched to the user's Wellhub booking for a class running now, or, without a booking, given a
// free spot in that class (walk-in). Either way they're marked as here and the visit is validated with the
// Access Control API (that is what Wellhub pays for). With no class running, or a full one, the check-in
// is recorded but not validated.
//
// Wellhub allows 1 second for the reply (then retries 3 times), so the event is decided and saved in the
// database first and the reply goes straight back; the calls to Wellhub (answer, validate, capacity) run
// after it. Any that fail are retried by wellhub-sync (every 10 minutes, inside the 15- and 20-minute limits).
import { adminClient } from '../_shared/http.ts';
import { parseWellhubEvent, storablePayload, verifyWellhubSignature, wellhubApi, wellhubConfig } from '../_shared/wellhub.ts';
import { runSync, sendAnswer, validateCheckin } from '../_shared/wellhubSync.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

/** Run after the reply where the Edge runtime allows it; elsewhere (tests) run before it. */
async function afterReply(task: () => Promise<unknown>) {
  const p = task().catch((e) => console.error('Wellhub follow-up failed', e instanceof Error ? e.message : e));
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(p);
  else await p;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });

  const rawBody = await req.text();
  const ok = await verifyWellhubSignature(Deno.env.get('WELLHUB_WEBHOOK_SECRET') ?? '', rawBody, req.headers.get('x-gympass-signature'));
  if (!ok) {
    console.error('Wellhub signature verification failed');
    return new Response('invalid signature', { status: 401 });
  }
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return new Response('invalid body', { status: 400 }); }

  const cfg = wellhubConfig();
  if (!cfg) {
    console.error('Wellhub webhook received but WELLHUB_* secrets are not set');
    return new Response('not configured', { status: 503 }); // Wellhub retries
  }
  const env = cfg.environment;
  const event = parseWellhubEvent(body);
  const db = adminClient();
  const api = wellhubApi(cfg);

  // Once per event. A repeat that was fully handled gets the same reply; one that failed half-way
  // (no outcome saved) is handled again, which the database functions make safe.
  const { data: seen } = await db.from('wellhub_events').select('outcome').eq('environment', env).eq('event_id', event.eventId).maybeSingle();
  if (seen?.outcome) return Response.json({ received: true, repeat: true });
  if (!seen) {
    const eventType = event.kind === 'unknown' ? event.eventType || 'unknown' : event.kind;
    await db.from('wellhub_events').insert({ environment: env, event_id: event.eventId, event_type: eventType, payload: storablePayload(body) });
  }
  const done = async (outcome: Record<string, unknown>) => {
    await db.from('wellhub_events').update({ outcome }).eq('environment', env).eq('event_id', event.eventId);
    return Response.json({ received: true, ...outcome });
  };

  if (event.kind === 'unknown') return done({ ignored: `event type "${event.eventType}"` });
  if (event.gymId != null && event.gymId !== cfg.gymId) return done({ ignored: `gym ${event.gymId}` });

  if (event.kind === 'booking_requested') {
    const { data, error } = await db.rpc('wellhub_request_booking', {
      p_env: env, p_booking_number: event.bookingNumber, p_slot_id: event.slotId, p_class_id: event.classId,
      p_user_id: event.user.id, p_name: event.user.name, p_email: event.user.email,
    });
    if (error) {
      console.error('wellhub_request_booking failed', error.message);
      return new Response('error', { status: 500 }); // Wellhub retries
    }
    const reply = await done({ booking: event.bookingNumber, answer: data.answer, reason: data.reason ?? null });
    await afterReply(async () => {
      if (!data.answered) {
        const { data: b } = await db.from('wellhub_bookings').select('id, booking_number, answer, reject_reason, answer_attempts, answered_at').eq('id', data.booking_id).single();
        if (b && !b.answered_at) await sendAnswer(db, api, b);
      }
      // Tell Wellhub the class has one spot fewer.
      if (data.answer === 'RESERVED' && data.session_id) await runSync(db, api, cfg, { onlySessionId: data.session_id });
    });
    return reply;
  }

  if (event.kind === 'booking_cancelled') {
    const { data, error } = await db.rpc('wellhub_cancel_booking', { p_env: env, p_booking_number: event.bookingNumber, p_late: event.late });
    if (error) {
      console.error('wellhub_cancel_booking failed', error.message);
      return new Response('error', { status: 500 });
    }
    const reply = await done({ booking: event.bookingNumber, status: data.status ?? 'unknown_booking' });
    if (data.found && !data.repeat && data.session_id) {
      await afterReply(() => runSync(db, api, cfg, { onlySessionId: data.session_id }));
    }
    return reply;
  }

  // Check-in
  const { data, error } = await db.rpc('wellhub_record_checkin', {
    p_env: env, p_event_id: event.eventId, p_user_id: event.user.id, p_name: event.user.name, p_email: event.user.email,
    p_product_id: event.productId, p_at: event.at.toISOString(), p_booking_number: event.bookingNumber,
  });
  if (error) {
    console.error('wellhub_record_checkin failed', error.message);
    return new Response('error', { status: 500 });
  }
  if (!data.matched) console.warn(`Wellhub check-in not confirmed (${data.reason})`, event.at.toISOString());
  const reply = await done({ checkin: data.checkin_id, matched: data.matched, walk_in: data.walk_in, reason: data.reason ?? null });
  await afterReply(async () => {
    if (data.matched && !data.validated) await validateCheckin(db, api, data.checkin_id, event.user.id, [5_000, 15_000]);
    // A walk-in took a spot: tell Wellhub the class has one fewer.
    if (data.walk_in && !data.repeat && data.session_id) await runSync(db, api, cfg, { onlySessionId: data.session_id });
  });
  return reply;
});
