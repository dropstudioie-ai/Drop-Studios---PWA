import { useState } from 'react';
import { useAsync } from '../lib/useAsync';
import { rentals, STATUS_LABEL, type RenterProfile } from '../lib/rentals';
import { formatPrice } from '../domain/money';
import { messageFor } from '../domain/messages';
import { Avatar } from './Avatar';
import { ErrorNotice, Sheet, Spinner, useToast } from './ui';

const euro = (c: number) => formatPrice(c, 'EUR');
const when = (a: string, b: string) => {
  const d = new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(a));
  const t = (x: string) => new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(x));
  return `${d}, ${t(a)}–${t(b)}`;
};
/** WhatsApp wants the full international number without + (Irish numbers starting 0 become 353…). */
export function waNumber(phone: string): string {
  const d = phone.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d.slice(1);
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0')) return `353${d.slice(1)}`;
  return d;
}

const STATUS_TONE: Record<string, string> = { confirmed: 'text-success', cancelled: 'text-danger', declined: 'text-danger', expired: 'text-muted', released: 'text-muted' };

/** Everything about one renter: contact details, totals, every rental (with cancellations and refunds), and the owner's flag. */
export function RenterSheet({ load, onClose, onChanged }: { load: { userId: string } | { bookingId: string }; onClose: () => void; onChanged?: () => void }) {
  const toast = useToast();
  const key = 'userId' in load ? load.userId : load.bookingId;
  const data = useAsync<RenterProfile>(() => ('userId' in load ? rentals.renter(load.userId) : rentals.renterByBooking(load.bookingId)), [key]);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const p = data.data;
  const date = (iso: string) => new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
  const saveFlag = async (value: string | null) => {
    setBusy(true);
    try { await rentals.setRenterFlag(p!.user_id, value); toast(value ? 'Flag saved' : 'Flag removed'); setEditing(false); data.reload(); onChanged?.(); }
    catch (e) { toast(messageFor((e as Error).message), 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={p?.full_name ?? 'Renter'}>
      {data.loading && !p ? <div className="py-8 text-center"><Spinner /></div> : data.error ? <ErrorNotice error={data.error} /> : p && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Avatar path={p.avatar_path} name={p.full_name} size={56} />
            <div className="min-w-0 text-sm">
              {p.email && <span className="block truncate font-semibold">{p.email}</span>}
              {p.phone && <span className="block">{p.phone}</span>}
              <span className="block text-xs text-muted">Account since {date(p.created_at)}{p.is_member ? ' · 💃 has an active membership' : ''}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {p.phone && <a className="btn-primary btn-sm" href={`tel:${p.phone.replace(/[^+\d]/g, '')}`}>📞 Call</a>}
            {p.phone && <a className="btn-outline btn-sm" href={`https://wa.me/${waNumber(p.phone)}`} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
            {p.phone && <a className="btn-outline btn-sm" href={`sms:${p.phone.replace(/[^+\d]/g, '')}`}>✉️ Text</a>}
            {p.email && <a className="btn-outline btn-sm" href={`mailto:${p.email}`}>📧 Email</a>}
          </div>

          {p.flag && !editing && (
            <div className="rounded-2xl bg-danger/10 p-3 text-sm">
              <p className="font-bold text-danger">🚩 Flagged: you approve every booking</p>
              {p.flag.note && <p className="mt-1 whitespace-pre-line text-ink">{p.flag.note}</p>}
              <div className="mt-2 flex gap-2">
                <button className="btn-ghost btn-sm" onClick={() => { setNote(p.flag?.note ?? ''); setEditing(true); }}>Edit note</button>
                <button className="btn-ghost btn-sm text-danger" disabled={busy} onClick={() => { if (confirm('Remove the flag? Their bookings will no longer always need your approval.')) void saveFlag(null); }}>Remove flag</button>
              </div>
            </div>
          )}
          {!p.flag && !editing && <button className="btn-ghost btn-sm" onClick={() => { setNote(''); setEditing(true); }}>🚩 Flag this renter</button>}
          {editing && (
            <div className="rounded-2xl border border-line p-3">
              <p className="text-sm font-semibold">Note to remember them by (only admins see it)</p>
              <p className="text-xs text-muted">Flagged renters’ bookings always need your approval.</p>
              <textarea className="input mt-2 min-h-24" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Cancelled two Saturdays at the last refundable moment" />
              <div className="mt-2 flex gap-2">
                <button className="btn-primary btn-sm" disabled={busy || !note.trim()} onClick={() => void saveFlag(note)}>{busy && <Spinner />}Save flag</button>
                <button className="btn-ghost btn-sm" onClick={() => setEditing(false)}>Close</button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-center text-sm sm:grid-cols-4">
            {[['Bookings', String(p.stats.bookings)], ['Paid', euro(p.stats.paid_cents)], ['Cancelled', String(p.stats.cancelled)], ['Refunded', euro(p.stats.refunded_cents)]].map(([k, v]) => (
              <div key={k} className="rounded-2xl bg-canvas p-2"><p className="text-lg font-black">{v}</p><p className="text-xs text-muted">{k}</p></div>
            ))}
          </div>
          {p.stats.late_cancels > 0 && <p className="text-xs font-semibold text-danger">{p.stats.late_cancels} paid booking{p.stats.late_cancels === 1 ? ' was' : 's were'} cancelled less than 14 days before.</p>}

          <div>
            <h3 className="font-bold">Booking history</h3>
            {p.history.length ? (
              <ul className="mt-1 divide-y divide-line">
                {p.history.map((h) => (
                  <li key={h.booking_id} className="py-2 text-sm">
                    <p><strong>{when(h.starts_at, h.ends_at)}</strong>{h.is_party ? ' 🎉' : ''}{h.series ? ' · weekly' : ''}{h.group_name ? ` · ${h.group_name}` : ''}</p>
                    <p className="text-xs text-muted">
                      <span className={`font-semibold ${STATUS_TONE[h.status] ?? ''}`}>{STATUS_LABEL[h.status] ?? h.status}</span>
                      {' · '}{euro(h.total_cents)}{h.paid ? ' paid' : ''} · booked {date(h.created_at)}
                      {h.cancelled_at ? ` · cancelled ${date(h.cancelled_at)}` : ''}
                      {h.refund_cents ? ` · refund ${euro(h.refund_cents)} ${h.refund_status === 'refunded' ? 'sent' : h.refund_status === 'failed' ? 'failed' : 'waiting for you'}` : ''}
                      {h.purpose ? ` · ${h.purpose}` : ''}{h.people ? ` · ${h.people} people` : ''}
                    </p>
                    {h.cancel_reason && <p className="text-xs text-ink-soft">Why they cancelled: “{h.cancel_reason}”</p>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">No bookings yet.</p>}
          </div>
        </div>
      )}
    </Sheet>
  );
}

