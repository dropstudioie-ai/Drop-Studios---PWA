-- Approved rentals: the approval email says when to pay by; a reminder goes out about an hour before an unpaid approval is released;
-- after that the time is free for others, but the renter can still pay for it without asking again while nobody else has taken it.
CREATE OR REPLACE FUNCTION public.admin_decide_rental(p_booking_id uuid, p_approve boolean, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  cfg public.rental_settings := (select r from public.rental_settings r limit 1);
  b public.rental_bookings;
  n int;
begin
  perform public._require_admin();
  select * into b from public.rental_bookings where id = p_booking_id for update;
  if not found then perform public._fail('not_found'); end if;
  if b.status <> 'pending_approval' then perform public._fail('rental_not_pending'); end if;
  if p_approve then
    update public.rental_bookings set status = 'awaiting_payment', hold_expires_at = now() + make_interval(hours => cfg.approval_hold_hours),
      decided_by = auth.uid(), admin_note = nullif(btrim(p_note), '')
    where status = 'pending_approval' and (id = b.id or (b.series_id is not null and series_id = b.series_id));
  else
    update public.rental_bookings set status = 'declined', decided_by = auth.uid(), admin_note = nullif(btrim(p_note), ''), hold_expires_at = null
    where status in ('pending_approval', 'held') and (id = b.id or (b.series_id is not null and series_id = b.series_id));
    if b.series_id is not null then update public.rental_series set status = 'ended' where id = b.series_id; end if;
  end if;
  get diagnostics n = row_count;
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  values (b.user_id, case when p_approve then 'rental_approved' else 'rental_declined' end,
    public._rental_payload(b) || jsonb_build_object('note', nullif(btrim(p_note), ''), 'pay_within_hours', cfg.approval_hold_hours, 'occurrences', n,
      'pay_by', now() + make_interval(hours => cfg.approval_hold_hours),
      'total_cents', (select sum(total_cents) from public.rental_bookings x where x.id = b.id or (b.series_id is not null and x.series_id = b.series_id and x.status = 'awaiting_payment'))),
    'rental_decided:' || b.id)
  on conflict (dedupe_key) do nothing;
  perform public._audit(case when p_approve then 'rental_approved' else 'rental_declined' end, 'rental_booking', b.id::text, jsonb_build_object('count', n));
  return jsonb_build_object('ok', true, 'bookings', n);
end;
$function$;

CREATE OR REPLACE FUNCTION public.rental_jobs()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  now_local timestamp := now() at time zone 'Europe/Dublin';
  today date := now_local::date;
  n_exp int; n_rel int; r record; bk public.rental_bookings;
begin
  -- Unpaid checkouts and approvals that ran out of time free the slot.
  update public.rental_bookings set status = 'expired' where status = 'awaiting_payment' and hold_expires_at < now();
  get diagnostics n_exp = row_count;
  -- Approved but still unpaid: one reminder about an hour before the time is released.
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  select b.user_id, 'rental_pay_reminder', public._rental_payload(b) || jsonb_build_object('pay_by', b.hold_expires_at,
      'occurrences', (select count(*) from public.rental_bookings x where b.series_id is not null and x.series_id = b.series_id and x.status = 'awaiting_payment'),
      'total_cents', (select sum(total_cents) from public.rental_bookings x where x.id = b.id or (b.series_id is not null and x.series_id = b.series_id and x.status = 'awaiting_payment'))),
    'rental_payrem:' || coalesce(b.series_id, b.id) || ':' || b.hold_expires_at
  from (select distinct on (coalesce(series_id, id)) * from public.rental_bookings
        where status = 'awaiting_payment' and decided_by is not null
          and hold_expires_at > now() and hold_expires_at <= now() + interval '75 minutes'
        order by coalesce(series_id, id), starts_at) b
  on conflict (dedupe_key) do nothing;
  -- Next month's slots not paid by the end of this month are released for others.
  for r in
    with rel as (update public.rental_bookings set status = 'released' where status = 'held' and hold_expires_at < now() returning *)
    select user_id, series_id, min(starts_at) first_at, count(*) n from rel group by user_id, series_id
  loop
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    values (r.user_id, 'rental_released', jsonb_build_object('first_at', r.first_at, 'count', r.n), 'rental_rel:' || r.series_id || ':' || today)
    on conflict (dedupe_key) do nothing;
  end loop;
  get diagnostics n_rel = row_count;

  -- Last week of the month: remind series renters to pay next month.
  if (today + 7) >= (date_trunc('month', today) + interval '1 month')::date then
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    select b.user_id, 'rental_next_month_due', jsonb_build_object('count', count(*), 'total_cents', sum(b.total_cents), 'first_at', min(b.starts_at),
        'deadline', max(b.hold_expires_at), 'group_name', max(b.group_name)), 'rental_due:' || b.series_id || ':' || max(b.month_key)
    from public.rental_bookings b where b.status = 'held' and b.payment_id is null
    group by b.user_id, b.series_id
    on conflict (dedupe_key) do nothing;
  end if;

  -- Reminders: the renter a day before; the owner a day before and 2 hours before.
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  select b.user_id, 'rental_reminder', public._rental_payload(b) || jsonb_build_object('access_code', (select access_code from public.rental_private limit 1)), 'rental_rem24:' || b.id
  from public.rental_bookings b where b.status = 'confirmed' and b.starts_at > now() and b.starts_at <= now() + interval '24 hours'
  on conflict (dedupe_key) do nothing;
  for bk in select b.* from public.rental_bookings b where b.status = 'confirmed' and b.starts_at > now() and b.starts_at <= now() + interval '24 hours' loop
    perform public._rental_tell_owner('rental_owner_reminder', public._rental_payload(bk) || jsonb_build_object('when', 'tomorrow'), 'rental_own24:' || bk.id);
    if bk.starts_at <= now() + interval '2 hours' then
      perform public._rental_tell_owner('rental_owner_reminder', public._rental_payload(bk) || jsonb_build_object('when', 'in 2 hours'), 'rental_own2:' || bk.id);
    end if;
  end loop;

  -- Thamires' rental reports for the owner: daily at 21:00, weekly on Monday 08:00, monthly on the 1st at 08:00.
  if extract(hour from now_local) >= 21 then
    perform public._rental_tell_owner('rental_report', public.rental_report_payload('daily'), 'rental_rep_d:' || today);
  end if;
  if extract(isodow from now_local) = 1 and extract(hour from now_local) >= 8 then
    perform public._rental_tell_owner('rental_report', public.rental_report_payload('weekly'), 'rental_rep_w:' || today);
  end if;
  if extract(day from now_local) = 1 and extract(hour from now_local) >= 8 then
    perform public._rental_tell_owner('rental_report', public.rental_report_payload('monthly'), 'rental_rep_m:' || today);
  end if;
  -- Regular hires waiting for confirmation: ask the owner 6 days and 2 days before the deadline, on the day,
  -- and once after it (the times stay closed until the owner frees them).
  for r in
    select k.confirm_by, case when today > k.confirm_by then 'late' when today = k.confirm_by then 'due' when today >= k.confirm_by - 2 then 'soon' else 'first' end stage,
      jsonb_agg(distinct jsonb_build_object('title', k.title, 'day', trim(to_char(k.starts_at at time zone 'Europe/Dublin', 'Day')),
        'from', to_char(k.starts_at at time zone 'Europe/Dublin', 'HH24:MI'), 'to', to_char(k.ends_at at time zone 'Europe/Dublin', 'HH24:MI'))) slots,
      min(k.starts_at) first_at, max(k.ends_at) last_at
    from public.rental_blocks k
    where k.confirm_by is not null and k.ends_at > now() and today >= k.confirm_by - 6 and today <= k.confirm_by + 1
    group by k.confirm_by, 2
  loop
    perform public._rental_tell_owner('rental_blocks_confirm', jsonb_build_object('confirm_by', r.confirm_by, 'slots', r.slots,
      'first_at', r.first_at, 'last_at', r.last_at, 'late', r.stage = 'late'), 'rental_blk:' || r.confirm_by || ':' || r.stage);
  end loop;
  return jsonb_build_object('expired', n_exp, 'released', n_rel);
end;
$function$;

create or replace function public.create_rental_checkout(p_booking_ids uuid[], p_idempotency_key text, p_provider public.payment_provider)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  cfg public.rental_settings := (select r from public.rental_settings r limit 1);
  pay public.payments;
  v_total int; v_n int; v_first timestamptz; b public.rental_bookings;
begin
  if v_uid is null then perform public._fail('not_authenticated'); end if;
  if p_provider not in ('square', 'dev_test') then perform public._fail('invalid_provider'); end if;
  if coalesce(length(p_idempotency_key), 0) < 8 then perform public._fail('invalid_idempotency_key'); end if;
  select * into pay from public.payments where user_id = v_uid and idempotency_key = p_idempotency_key;
  if not found then
    perform 1 from public.rental_bookings where id = any (p_booking_ids) for update;
    -- An approval whose time to pay ran out can still be paid while the time is free: no need to ask again.
    for b in select * from public.rental_bookings where id = any (p_booking_ids) and user_id = v_uid and decided_by is not null
               and starts_at > now() and (status = 'expired' or (status = 'awaiting_payment' and hold_expires_at <= now())) loop
      perform public._rental_check(v_uid, b.starts_at, b.ends_at, b.id);   -- fails if a class, a regular hire or someone else now has the time
      begin
        update public.rental_bookings set status = 'awaiting_payment', hold_expires_at = now() + make_interval(mins => cfg.hold_minutes) where id = b.id;
      exception when exclusion_violation then perform public._fail('rental_unavailable');
      end;
    end loop;
    select count(*), sum(total_cents), min(starts_at) into v_n, v_total, v_first from public.rental_bookings
    where id = any (p_booking_ids) and user_id = v_uid and status in ('awaiting_payment', 'held')
      and (hold_expires_at is null or hold_expires_at > now());
    if v_n is distinct from cardinality(p_booking_ids) or v_n = 0 then perform public._fail('rental_not_payable'); end if;
    insert into public.payments (user_id, plan_snapshot, amount_cents, currency, provider, is_test, idempotency_key, created_by, kind)
    values (v_uid, jsonb_build_object('plan_name', 'Studio rental' || case when v_n > 1 then format(' (%s bookings)', v_n) else '' end,
      'class_count', v_n, 'billing_interval', 'one_off'), v_total, 'EUR', p_provider, p_provider = 'dev_test', p_idempotency_key, v_uid, 'rental')
    returning * into pay;
    -- Paying keeps the slot a little longer (held next-month slots keep their month-end deadline).
    update public.rental_bookings set payment_id = pay.id,
      hold_expires_at = case when status = 'awaiting_payment' then greatest(hold_expires_at, now() + make_interval(mins => cfg.hold_minutes)) else hold_expires_at end
    where id = any (p_booking_ids);
  end if;
  return jsonb_build_object('payment_id', pay.id, 'status', pay.status, 'amount_cents', pay.amount_cents, 'currency', pay.currency,
    'plan_name', pay.plan_snapshot ->> 'plan_name', 'class_count', (pay.plan_snapshot ->> 'class_count')::int, 'provider', pay.provider,
    'provider_session_id', pay.provider_session_id, 'is_test', pay.is_test, 'superseded', '[]'::jsonb, 'plan_id', null,
    'billing_interval', 'one_off', 'commitment_months', null, 'kind', 'rental');
end;
$$;
