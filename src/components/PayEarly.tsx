import { useState } from 'react';
import { api } from '../api';
import { useAsync } from '../lib/useAsync';
import { manageSubscription } from '../lib/payments';
import { messageFor } from '../domain/messages';
import { formatPrice } from '../domain/money';
import { formatKey } from '../domain/time';
import { isUnlimited } from '../domain/plans';

/**
 * "Pay next month now": a monthly member who has used all this month's classes
 * pays the next month today and gets its classes straight away. Shown only when
 * the server says it's allowed.
 */
export function PayEarlyButton({ subscriptionId, className, onPaid }: { subscriptionId: string; className?: string; onPaid?: () => void }) {
  const info = useAsync(() => api.canPayEarly(subscriptionId).catch(() => null), [subscriptionId]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'charged' | 'queued' | null>(null);
  const d = info.data;
  if (!d?.ok) return null;

  const price = formatPrice(d.price_cents, d.currency);
  const classes = isUnlimited(d.class_count) ? 'a month of unlimited classes' : `${d.class_count} classes`;

  const pay = async () => {
    setBusy(true); setError(null);
    try {
      const r = await manageSubscription('pay_early', subscriptionId);
      setDone(r.charged ? 'charged' : 'queued');
      onPaid?.();
    } catch (e) {
      setError(messageFor((e as { code?: string }).code ?? (e as Error).message));
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <p className="rounded-2xl bg-white/95 p-4 text-left text-sm text-ink" role="status">
        <strong>Done.</strong> {done === 'charged'
          ? `We’ve charged ${price} to your saved card. Your ${classes} appear in the app within a few minutes.`
          : `Your payment of ${price} goes through within the hour, and your ${classes} appear straight after.`}
        {' '}Square may email you that your old subscription was cancelled: that’s expected, your membership carries on.
      </p>
    );
  }

  if (!confirming) {
    return (
      <button type="button" className={className ?? 'btn-primary'} onClick={() => setConfirming(true)}>
        Pay next month now ({price})
      </button>
    );
  }

  return (
    <div className="rounded-2xl bg-white p-4 text-left text-sm text-ink shadow-lg" role="dialog" aria-label="Pay next month now">
      <p className="font-bold">Pay next month now?</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">
        <li>We charge <strong className="text-ink">{price}</strong> to the card you pay with today, and you get {classes} right away.</li>
        {d.next_billing_on && <li>Instead of {formatKey(d.next_billing_on, { day: 'numeric', month: 'long' })}, your new month starts today{d.payments_left > 1 ? ', and your later payments move earlier by the same number of days' : ''}.</li>}
        <li>It’s the same membership: no extra payment is added.</li>
      </ul>
      {error && <p className="mt-2 font-semibold text-danger" role="alert">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={busy} onClick={pay}>{busy ? 'Paying…' : `Pay ${price} now`}</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => setConfirming(false)}>Not now</button>
      </div>
    </div>
  );
}
