// Admins refund a payment from the app (members can't). Square processes the
// refund; its refund webhook then records it in the audit log and marks a full
// refund on the payment.
import { adminClient, corsHeaders, dbErrorCode, json, userClient } from '../_shared/http.ts';
import { refundPayment, squareConfig, squarePaymentIdFor } from '../_shared/squareApi.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'method_not_allowed' }, 405);
  const body = await req.json().catch(() => null) as { payment_id?: string; rental_booking_id?: string; amount_cents?: number; reason?: string } | null;
  if (typeof body?.rental_booking_id === 'string') return rentalRefund(req, body.rental_booking_id);
  if (typeof body?.payment_id !== 'string' || !body.reason?.trim()) return json(req, { error: 'invalid_request' }, 400);

  // Refunds only happen when a logged-in admin with finance access presses Refund in the app.
  const supa = userClient(req);
  const { data: auth } = await supa.auth.getUser();
  if (!auth.user) return json(req, { error: 'not_authenticated' }, 401);
  // Admin check and refundable check happen in the database.
  const { data: pay, error } = await supa.rpc('admin_can_refund', { p_payment_id: body.payment_id });
  if (error) return json(req, { error: dbErrorCode(error) }, 400);

  const amount = Math.round(body.amount_cents ?? pay.amount_cents);
  if (!(amount > 0 && amount <= pay.amount_cents)) return json(req, { error: 'invalid_amount' }, 400);

  const cfg = squareConfig();
  if (!cfg) return json(req, { error: 'payments_not_configured' }, 503);
  const squarePaymentId = pay.provider_payment_id ?? await squarePaymentIdFor(cfg, pay.provider_payment_ref);
  if (!squarePaymentId) return json(req, { error: 'payment_not_found_at_provider' }, 404);
  if (!pay.provider_payment_id) await adminClient().from('payments').update({ provider_payment_id: squarePaymentId }).eq('id', pay.payment_id);

  const r = await refundPayment(cfg, { paymentId: pay.payment_id, squarePaymentId, amountCents: amount, currency: pay.currency, reason: body.reason });
  if (!r.ok) return json(req, { error: 'refund_failed' }, 502);
  await adminClient().from('audit_log').insert({
    action: 'refund_requested', entity_type: 'payment', entity_id: pay.payment_id, actor_id: auth.user.id,
    details: { amount_cents: amount, reason: body.reason, square_refund: r.body.refund?.id, status: r.body.refund?.status },
  });
  return json(req, { ok: true, status: r.body.refund?.status ?? 'PENDING' });
});

/** An admin sends a cancelled rental's pending refund (its share of the payment) and the renter is told. */
async function rentalRefund(req: Request, bookingId: string) {
  const supa = userClient(req);
  const { data: auth } = await supa.auth.getUser();
  if (!auth.user) return json(req, { error: 'not_authenticated' }, 401);
  const { data: info, error } = await supa.rpc('admin_rental_refund_info', { p_booking_id: bookingId });
  if (error) return json(req, { error: dbErrorCode(error) }, 400);
  let ok = false;
  let refundId: string | undefined;
  const cfg = squareConfig();
  if (info.provider === 'square') {
    if (!cfg) return json(req, { error: 'payments_not_configured' }, 503);
    const squarePaymentId = info.provider_payment_id ?? await squarePaymentIdFor(cfg, info.provider_payment_ref);
    if (!squarePaymentId) return json(req, { error: 'payment_not_found_at_provider' }, 404);
    const r = await refundPayment(cfg, { paymentId: `${info.payment_id}-${bookingId}`, squarePaymentId, amountCents: info.amount_cents, currency: info.currency ?? 'EUR', reason: 'Studio rental cancelled' });
    ok = r.ok; refundId = r.body?.refund?.id;
  } else if (info.provider === 'dev_test') ok = true;
  const admin = adminClient();
  await admin.rpc('record_rental_refund', { p_booking_id: bookingId, p_ok: ok });
  if (!ok) return json(req, { error: 'refund_failed' }, 502);
  await admin.from('audit_log').insert({
    action: 'refund_requested', entity_type: 'payment', entity_id: info.payment_id, actor_id: auth.user.id,
    details: { amount_cents: info.amount_cents, reason: 'Studio rental cancelled', rental_booking_id: bookingId, square_refund: refundId },
  });
  const eur = `€${(info.amount_cents / 100).toFixed(info.amount_cents % 100 ? 2 : 0)}`;
  await admin.from('notification_outbox').insert({
    user_id: info.user_id, kind: 'studio_message', dedupe_key: `rental_refund_sent:${bookingId}`,
    payload: { subject: `Your refund of ${eur} is on its way`, body: `We've refunded ${eur} to your card for your cancelled studio booking. It usually shows within 5–10 working days.`, signoff: 'Drop Studios', url: '/account' },
  });
  return json(req, { ok: true });
}
