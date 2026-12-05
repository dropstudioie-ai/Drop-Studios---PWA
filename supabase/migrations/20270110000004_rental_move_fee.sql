-- Moving a studio booking is no longer always free:
--   7+ days before:            free
--   7 days to 24 hours before: 50% of the booking, paid before the move happens
--   under 24 hours:            can't be moved
-- Admins can still move any booking for free. Bookings made before this
-- policy keep free moves up to 24 hours before (the terms they agreed to).

alter table public.rental_settings
  add column if not exists move_free_days int not null default 7,
  add column if not exists move_fee_percent int not null default 50 check (move_fee_percent between 0 and 100);

create table if not exists public.rental_moves (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.rental_bookings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  new_starts_at timestamptz not null,
  new_ends_at timestamptz not null,
  fee_cents int not null check (fee_cents > 0),
  payment_id uuid references public.payments(id) on delete set null,
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment', 'done', 'lost', 'expired')),
  created_at timestamptz not null default now()
);
create index if not exists rental_moves_payment on public.rental_moves (payment_id);
alter table public.rental_moves enable row level security;
revoke all on public.rental_moves from anon, authenticated;

-- What moving this booking now costs (0 = free).
create or replace function public.rental_move_fee(p_booking_id uuid)
returns int
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  b public.rental_bookings; cfg public.rental_settings;
begin
  select * into b from public.rental_bookings where id = p_booking_id;
  if not found or (b.user_id <> auth.uid() and not public.is_admin()) then return 0; end if;
  if public.is_admin() or b.status <> 'confirmed' or b.payment_id is null then return 0; end if;
  select * into cfg from public.rental_settings limit 1;
  if b.created_at < cfg.refund_policy_from then return 0; end if;          -- booked under the old terms
  if b.starts_at - now() >= make_interval(days => cfg.move_free_days) then return 0; end if;
  return greatest(round(b.total_cents * cfg.move_fee_percent / 100.0)::int, 0);
end;
$$;
revoke all on function public.rental_move_fee(uuid) from public, anon;
grant execute on function public.rental_move_fee(uuid) to authenticated;

-- The same checks as a free move, without moving anything.
create or replace function public._rental_move_check(b public.rental_bookings, p_new_start timestamptz)
returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r text[]; v_end timestamptz := p_new_start + (b.ends_at - b.starts_at); v_price jsonb;
begin
  if b.status not in ('confirmed', 'awaiting_payment', 'held') then perform public._fail('rental_not_active'); end if;
  if now() > b.starts_at - interval '24 hours' and not public.is_admin() then perform public._fail('rental_reschedule_too_late'); end if;
  r := array_remove(public._rental_check(b.user_id, p_new_start, v_end, b.id), 'first_time');
  if cardinality(r) > 0 and not public.is_admin() then perform public._fail('rental_needs_approval'); end if;
  v_price := public.rental_price(p_new_start, v_end, b.is_party);
  if (v_price ->> 'total_cents')::int > b.total_cents and b.status = 'confirmed' and not public.is_admin() then perform public._fail('rental_reschedule_price_higher'); end if;
  return v_end;
end;
$$;
revoke all on function public._rental_move_check(public.rental_bookings, timestamptz) from public, anon, authenticated;

-- A move that costs a fee: the new time is checked now and the renter pays; it moves once paid.
create or replace function public.request_rental_move(p_booking_id uuid, p_new_start timestamptz)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.rental_bookings; v_end timestamptz; v_fee int; v_id uuid;
begin
  select * into b from public.rental_bookings where id = p_booking_id for update;
  if not found or b.user_id <> auth.uid() then perform public._fail('not_found'); end if;
  v_end := public._rental_move_check(b, p_new_start);
  v_fee := public.rental_move_fee(b.id);
  if v_fee <= 0 then perform public._fail('rental_move_is_free'); end if;
  update public.rental_moves set status = 'expired' where booking_id = b.id and status = 'awaiting_payment';
  insert into public.rental_moves (booking_id, user_id, new_starts_at, new_ends_at, fee_cents)
  values (b.id, b.user_id, p_new_start, v_end, v_fee) returning id into v_id;
  return jsonb_build_object('move_id', v_id, 'fee_cents', v_fee);
end;
$$;
revoke all on function public.request_rental_move(uuid, timestamptz) from public, anon;
grant execute on function public.request_rental_move(uuid, timestamptz) to authenticated;

-- Payment for a move's fee (same shape as create_rental_checkout).
create or replace function public.create_rental_move_checkout(p_move_id uuid, p_idempotency_key text, p_provider public.payment_provider)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); mv public.rental_moves; pay public.payments; b public.rental_bookings;
begin
  if v_uid is null then perform public._fail('not_authenticated'); end if;
  if p_provider not in ('square', 'dev_test') then perform public._fail('invalid_provider'); end if;
  if coalesce(length(p_idempotency_key), 0) < 8 then perform public._fail('invalid_idempotency_key'); end if;
  select * into pay from public.payments where user_id = v_uid and idempotency_key = p_idempotency_key;
  if not found then
    select * into mv from public.rental_moves where id = p_move_id and user_id = v_uid for update;
    if not found or mv.status <> 'awaiting_payment' or mv.created_at < now() - interval '2 hours' then perform public._fail('rental_not_payable'); end if;
    select * into b from public.rental_bookings where id = mv.booking_id;
    perform public._rental_move_check(b, mv.new_starts_at);   -- still free and allowed?
    insert into public.payments (user_id, plan_snapshot, amount_cents, currency, provider, is_test, idempotency_key, created_by, kind)
    values (v_uid, jsonb_build_object('plan_name', 'Studio booking change fee', 'class_count', 1, 'billing_interval', 'one_off'),
      mv.fee_cents, 'EUR', p_provider, p_provider = 'dev_test', p_idempotency_key, v_uid, 'rental')
    returning * into pay;
    update public.rental_moves set payment_id = pay.id where id = mv.id;
  end if;
  return jsonb_build_object('payment_id', pay.id, 'status', pay.status, 'amount_cents', pay.amount_cents, 'currency', pay.currency,
    'plan_name', pay.plan_snapshot ->> 'plan_name', 'class_count', 1, 'provider', pay.provider,
    'provider_session_id', pay.provider_session_id, 'is_test', pay.is_test, 'superseded', '[]'::jsonb, 'plan_id', null,
    'billing_interval', 'one_off', 'commitment_months', null, 'kind', 'rental');
end;
$$;
revoke all on function public.create_rental_move_checkout(uuid, text, public.payment_provider) from public, anon;
grant execute on function public.create_rental_move_checkout(uuid, text, public.payment_provider) to authenticated;

-- A paid move fee moves the booking (or, if someone took the time meanwhile, the owner is told).
create or replace function public._apply_rental_move(pay public.payments)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  mv public.rental_moves; b public.rental_bookings;
begin
  select * into mv from public.rental_moves where payment_id = pay.id for update;
  if mv.status = 'done' then return jsonb_build_object('ok', true, 'moved', true); end if;
  select * into b from public.rental_bookings where id = mv.booking_id for update;
  begin
    update public.rental_bookings set starts_at = mv.new_starts_at, ends_at = mv.new_ends_at where id = b.id;
    update public.rental_moves set status = 'done' where id = mv.id;
  exception when exclusion_violation then
    update public.rental_moves set status = 'lost' where id = mv.id;
    update public.payments set review_reason = 'rental_slot_lost' where id = pay.id;
    perform public._rental_tell_owner('rental_problem', jsonb_build_object('payment_id', pay.id, 'lost', 1,
      'renter', (select full_name from public.profiles where id = pay.user_id)), 'rental_move_lost:' || pay.id);
    return jsonb_build_object('ok', true, 'moved', false);
  end;
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  values (b.user_id, 'rental_rescheduled', public._rental_payload(b) || jsonb_build_object('new_starts_at', mv.new_starts_at, 'new_ends_at', mv.new_ends_at, 'fee_cents', mv.fee_cents), 'rental_resch:' || b.id || ':' || mv.id)
  on conflict (dedupe_key) do nothing;
  perform public._rental_tell_owner('rental_rescheduled', public._rental_payload(b) || jsonb_build_object('new_starts_at', mv.new_starts_at, 'new_ends_at', mv.new_ends_at, 'owner', true, 'fee_cents', mv.fee_cents),
    'rental_resch_owner:' || b.id || ':' || mv.id);
  perform public._audit('rental_rescheduled', 'rental_booking', b.id::text, jsonb_build_object('from', b.starts_at, 'to', mv.new_starts_at, 'fee_cents', mv.fee_cents));
  return jsonb_build_object('ok', true, 'moved', true);
end;
$$;
revoke all on function public._apply_rental_move(public.payments) from public, anon, authenticated;

-- Free moves: renters can only move for free 7+ days before (or under their original terms).
create or replace function public.reschedule_rental(p_booking_id uuid, p_new_start timestamptz)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.rental_bookings; v_end timestamptz;
begin
  select * into b from public.rental_bookings where id = p_booking_id for update;
  if not found or (b.user_id <> auth.uid() and not public.is_admin()) then perform public._fail('not_found'); end if;
  v_end := public._rental_move_check(b, p_new_start);
  if public.rental_move_fee(b.id) > 0 then perform public._fail('rental_move_fee_required'); end if;
  update public.rental_bookings set starts_at = p_new_start, ends_at = v_end,
    rent_cents = case when status = 'confirmed' then rent_cents else ((public.rental_price(p_new_start, v_end, b.is_party)) ->> 'rent_cents')::int end,
    total_cents = case when status = 'confirmed' then total_cents else ((public.rental_price(p_new_start, v_end, b.is_party)) ->> 'total_cents')::int end
  where id = b.id;
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  values (b.user_id, 'rental_rescheduled', public._rental_payload(b) || jsonb_build_object('new_starts_at', p_new_start, 'new_ends_at', v_end), 'rental_resch:' || b.id || ':' || extract(epoch from now())::bigint)
  on conflict (dedupe_key) do nothing;
  perform public._rental_tell_owner('rental_rescheduled', public._rental_payload(b) || jsonb_build_object('new_starts_at', p_new_start, 'new_ends_at', v_end, 'owner', true),
    'rental_resch_owner:' || b.id || ':' || extract(epoch from now())::bigint);
  perform public._audit('rental_rescheduled', 'rental_booking', b.id::text, jsonb_build_object('from', b.starts_at, 'to', p_new_start));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public._confirm_rental(pay payments)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  b record; n int := 0; lost int := 0; v_series uuid; v_month date; first_b public.rental_bookings;
begin
  -- A fee for moving a booking: apply the move instead.
  if exists (select 1 from public.rental_moves where payment_id = pay.id) then return public._apply_rental_move(pay); end if;
  for b in select * from public.rental_bookings where payment_id = pay.id order by starts_at loop
    begin
      update public.rental_bookings set status = 'confirmed', hold_expires_at = null where id = b.id and status <> 'confirmed';
      n := n + 1;
      v_series := coalesce(v_series, b.series_id); v_month := greatest(v_month, b.month_key);
    exception when exclusion_violation then
      lost := lost + 1;   -- the hold ran out and someone else took the slot: the owner sorts it out
    end;
  end loop;
  if lost > 0 then
    update public.payments set review_reason = 'rental_slot_lost' where id = pay.id;
    perform public._rental_tell_owner('rental_problem', jsonb_build_object('payment_id', pay.id, 'lost', lost,
      'renter', (select full_name from public.profiles where id = pay.user_id)), 'rental_lost:' || pay.id);
  end if;
  if v_series is not null and v_month is not null then perform public._rental_hold_next_month(v_series, v_month); end if;
  select * into first_b from public.rental_bookings where payment_id = pay.id order by starts_at limit 1;
  if found then
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    values (pay.user_id, 'rental_confirmed', public._rental_payload(first_b) || jsonb_build_object('occurrences', n, 'paid_cents', pay.amount_cents,
      'access_code', (select access_code from public.rental_private limit 1), 'house_rules', (select house_rules from public.rental_settings limit 1), 'invoice', public._rental_invoice(pay.id)), 'rental_conf:' || pay.id)
    on conflict (dedupe_key) do nothing;
    perform public._rental_tell_owner('rental_booked', public._rental_payload(first_b) || jsonb_build_object('occurrences', n, 'paid_cents', pay.amount_cents), 'rental_booked:' || pay.id);
  end if;
  return jsonb_build_object('ok', true, 'rental_bookings', n, 'lost', lost);
end;
$function$;
