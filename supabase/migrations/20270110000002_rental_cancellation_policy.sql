-- Stricter rental cancellation policy. Late cancellations cost the studio:
-- other renters are turned away while a slot is held (e.g. two Saturdays
-- cancelled exactly 7 days before, after another renter was told no).
--   30+ days before: 50% refund
--   under 30 days:   no refund
--   rescheduling stays free up to 24 hours before
-- Renters must give a written reason when they cancel.
-- Bookings made before the policy started keep the terms they agreed to
-- (full refund up to 7 days before). Admins can still refund as they choose.

alter table public.rental_settings
  add column if not exists refund_window_days int not null default 30,
  add column if not exists refund_percent int not null default 50 check (refund_percent between 0 and 100),
  add column if not exists refund_policy_from timestamptz not null default now();

alter table public.rental_bookings
  add column if not exists cancel_reason text;

-- What a renter gets back if this booking is cancelled now.
create or replace function public.rental_refund_due(p_booking_id uuid)
returns int
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  b public.rental_bookings; cfg public.rental_settings; v_left interval;
begin
  select * into b from public.rental_bookings where id = p_booking_id;
  if not found or (b.user_id <> auth.uid() and not public.is_admin()) then return 0; end if;
  if b.status <> 'confirmed' or b.payment_id is null then return 0; end if;
  select * into cfg from public.rental_settings limit 1;
  v_left := b.starts_at - now();
  if b.created_at < cfg.refund_policy_from then
    return case when v_left >= interval '7 days' then b.total_cents else 0 end;
  end if;
  if v_left >= make_interval(days => cfg.refund_window_days) then
    return round(b.total_cents * cfg.refund_percent / 100.0)::int;
  end if;
  return 0;
end;
$$;
revoke all on function public.rental_refund_due(uuid) from public, anon;
grant execute on function public.rental_refund_due(uuid) to authenticated;

drop function if exists public.cancel_rental(uuid, boolean);
create or replace function public.cancel_rental(p_booking_id uuid, p_refund boolean default null, p_reason text default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  b public.rental_bookings; pay public.payments; v_refund int := 0;
begin
  select * into b from public.rental_bookings where id = p_booking_id for update;
  if not found or (b.user_id <> auth.uid() and not public.is_admin()) then perform public._fail('not_found'); end if;
  if b.status not in ('confirmed', 'awaiting_payment', 'held', 'pending_approval') then perform public._fail('rental_not_active'); end if;
  -- Renters explain why they're cancelling a paid booking.
  if b.status = 'confirmed' and not public.is_admin() and length(trim(coalesce(p_reason, ''))) < 10 then perform public._fail('cancel_reason_required'); end if;
  if b.status = 'confirmed' and b.payment_id is not null then
    select * into pay from public.payments where id = b.payment_id;
    -- Admins choose (p_refund true = full refund); otherwise the cancellation policy decides.
    if public.is_admin() and p_refund is not null then
      v_refund := case when p_refund then b.total_cents else 0 end;
    else
      v_refund := public.rental_refund_due(b.id);
    end if;
  end if;
  update public.rental_bookings set status = 'cancelled', cancelled_at = now(), hold_expires_at = null,
    cancel_reason = nullif(trim(p_reason), ''), refund_cents = nullif(v_refund, 0), refund_status = case when v_refund > 0 then 'pending' end
  where id = b.id;
  perform public._rental_tell_owner('rental_cancelled', public._rental_payload(b) || jsonb_build_object('refund_cents', v_refund, 'owner', true, 'reason', nullif(trim(p_reason), '')), 'rental_cancel_owner:' || b.id);
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  values (b.user_id, 'rental_cancelled', public._rental_payload(b) || jsonb_build_object('refund_cents', v_refund), 'rental_cancel:' || b.id)
  on conflict (dedupe_key) do nothing;
  perform public._audit('rental_cancelled', 'rental_booking', b.id::text, jsonb_build_object('refund_cents', v_refund, 'reason', nullif(trim(p_reason), '')));
  return jsonb_build_object('ok', true, 'refund_cents', v_refund, 'payment_id', pay.id, 'provider', pay.provider,
    'provider_payment_id', pay.provider_payment_id, 'provider_payment_ref', pay.provider_payment_ref, 'currency', pay.currency);
end;
$function$;
revoke all on function public.cancel_rental(uuid, boolean, text) from public, anon;
grant execute on function public.cancel_rental(uuid, boolean, text) to authenticated;

-- Admins see their own note on a renter (e.g. "always review") and why a booking was cancelled.
create or replace function public.admin_rentals(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return (select coalesce(jsonb_agg(public._rental_payload(b) || jsonb_build_object('status', b.status, 'series_id', b.series_id, 'month_key', b.month_key,
      'hold_expires_at', b.hold_expires_at, 'refund_cents', b.refund_cents, 'refund_status', b.refund_status, 'paid', b.payment_id is not null and b.status = 'confirmed',
      'created_at', b.created_at, 'cancel_reason', b.cancel_reason,
      'renter_note', (select a.note from public.rental_always_review a where a.user_id = b.user_id)) order by b.starts_at), '[]')
    from public.rental_bookings b where b.starts_at < p_to and b.ends_at > p_from);
end;
$$;
