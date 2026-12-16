// Run on a schedule (with send-notifications; see docs/DEPLOYMENT.md).
// Requires the x-cron-secret header. Restarts the Square subscription of
// paused monthly memberships on their new payment date, and records Square's
// fee on ticket payments whose webhook didn't include it (for workshop splits),
// and sends the Drop 2026 Recap gift: 10% back on a member's next membership payment.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { backfillPaymentFees, refundPayment, restartDueSubscriptions, squareConfig, squarePaymentIdFor, type SquareConfig } from '../_shared/squareApi.ts';
import { adminClient } from '../_shared/http.ts';

/** Refunds the 10% each qualifying member earned (once per member; the database decides who and how much). */
async function sendRecapCashbacks(db: SupabaseClient, cfg: SquareConfig) {
  const { data: due, error } = await db.rpc('recap_cashbacks_due');
  if (error) { console.error('recap cashbacks', error.message); return { recap_cashbacks: 0 }; }
  let sent = 0;
  for (const c of (due ?? []) as { user_id: string; payment_id: string; cashback_cents: number; amount_cents: number; currency: string; provider_payment_id: string | null; provider_payment_ref: string | null }[]) {
    if (!(c.cashback_cents > 0 && c.cashback_cents < c.amount_cents)) { await db.rpc('recap_cashback_result', { p_user_id: c.user_id, p_ok: false, p_error: 'invalid_amount' }); continue; }
    const squarePaymentId = c.provider_payment_id ?? await squarePaymentIdFor(cfg, c.provider_payment_ref).catch(() => null);
    if (!squarePaymentId) { console.error('recap cashback: Square payment not found yet', c.payment_id); continue; } // try again next hour
    const r = await refundPayment(cfg, {
      paymentId: c.payment_id, squarePaymentId, amountCents: c.cashback_cents, currency: c.currency,
      reason: 'Drop 2026 Recap gift: 10% back', idempotencyKey: `drop-recap-cashback-${c.payment_id}`,
    });
    await db.rpc('recap_cashback_result', { p_user_id: c.user_id, p_ok: r.ok, p_error: r.ok ? null : JSON.stringify(r.body).slice(0, 300) });
    if (r.ok) sent++;
  }
  return { recap_cashbacks: sent };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('forbidden', { status: 403 });
  const cfg = squareConfig();
  if (!cfg) return Response.json({ skipped: 'square not configured' });
  const db = adminClient();
  const restarts = await restartDueSubscriptions(db, cfg);
  const fees = await backfillPaymentFees(db, cfg).catch((e) => { console.error('fee backfill failed', e); return { fees_recorded: 0 }; });
  const recap = await sendRecapCashbacks(db, cfg).catch((e) => { console.error('recap cashbacks failed', e); return { recap_cashbacks: 0 }; });
  return Response.json({ ...restarts, ...fees, ...recap });
});
