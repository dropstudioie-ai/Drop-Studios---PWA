-- Wellhub, part 2: staff actions on the class list, the Wellhub report, Wellhub earnings in Finance,
-- and how long Wellhub data is kept.

-- ---------------------------------------------------------------------------
-- Who did what (staff check-in by hand, studio cancellation)
-- ---------------------------------------------------------------------------
alter table public.wellhub_bookings
  add column if not exists cancelled_by uuid references public.profiles (id) on delete set null,
  add column if not exists cancel_reason text,
  add column if not exists checked_in_by uuid references public.profiles (id) on delete set null;

alter table public.wellhub_checkins
  add column if not exists manual boolean not null default false,
  add column if not exists marked_by uuid references public.profiles (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Earnings: Wellhub pays per validated visit at the rate in the studio's contract (not available from
-- Wellhub's API), so the rate is entered here, dated so a rate change doesn't rewrite the past.
-- Payouts actually received are recorded per month to compare with the estimate. Finance admins only.
-- ---------------------------------------------------------------------------
create table if not exists public.wellhub_rates (
  valid_from date primary key,
  visit_cents int not null check (visit_cents >= 0),
  note text,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.wellhub_payouts (
  month date primary key check (extract(day from month) = 1),
  amount_cents int not null check (amount_cents >= 0),
  visits_paid int check (visits_paid >= 0),
  note text,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.wellhub_rates enable row level security;
alter table public.wellhub_payouts enable row level security;
revoke all on public.wellhub_rates, public.wellhub_payouts from anon, authenticated;
grant select on public.wellhub_rates, public.wellhub_payouts to authenticated;
drop policy if exists wellhub_rates_finance on public.wellhub_rates;
create policy wellhub_rates_finance on public.wellhub_rates for select to authenticated using (public.can_view_finance());
drop policy if exists wellhub_payouts_finance on public.wellhub_payouts;
create policy wellhub_payouts_finance on public.wellhub_payouts for select to authenticated using (public.can_view_finance());

create or replace function public.admin_set_wellhub_rate(p_valid_from date, p_visit_cents int, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._require_finance();
  if p_valid_from is null then perform public._fail('date_required'); end if;
  if p_visit_cents is null then
    delete from public.wellhub_rates where valid_from = p_valid_from;
  else
    if p_visit_cents < 0 or p_visit_cents > 100000 then perform public._fail('invalid_amount'); end if;
    insert into public.wellhub_rates (valid_from, visit_cents, note, updated_by)
    values (p_valid_from, p_visit_cents, nullif(btrim(p_note), ''), auth.uid())
    on conflict (valid_from) do update set visit_cents = excluded.visit_cents, note = excluded.note, updated_by = auth.uid(), updated_at = now();
  end if;
  perform public._audit('wellhub_rate_set', 'wellhub_rate', p_valid_from::text, jsonb_build_object('visit_cents', p_visit_cents));
end;
$$;

create or replace function public.admin_set_wellhub_payout(p_month date, p_amount_cents int, p_visits_paid int default null, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_month date := date_trunc('month', p_month)::date;
begin
  perform public._require_finance();
  if p_month is null then perform public._fail('date_required'); end if;
  if p_amount_cents is null then
    delete from public.wellhub_payouts where month = v_month;
  else
    if p_amount_cents < 0 or p_amount_cents > 100000000 then perform public._fail('invalid_amount'); end if;
    insert into public.wellhub_payouts (month, amount_cents, visits_paid, note, updated_by)
    values (v_month, p_amount_cents, p_visits_paid, nullif(btrim(p_note), ''), auth.uid())
    on conflict (month) do update set amount_cents = excluded.amount_cents, visits_paid = excluded.visits_paid,
      note = excluded.note, updated_by = auth.uid(), updated_at = now();
  end if;
  perform public._audit('wellhub_payout_set', 'wellhub_payout', v_month::text, jsonb_build_object('amount_cents', p_amount_cents, 'visits_paid', p_visits_paid));
end;
$$;

-- Rate for a visit on a given day (null when no rate has been entered yet).
create or replace function public._wellhub_rate_on(p_day date)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select visit_cents from public.wellhub_rates where valid_from <= p_day order by valid_from desc limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Staff check-in by hand: for a guest whose phone fails at the door. Same window as adding a member
-- (from 1 hour before class; until 20 minutes after it ends for teachers, 14 days for admins).
-- Wellhub only pays for visits it can validate, and it validates a visit only after the guest checks
-- in with the Wellhub app, so the edge function tries and records the answer.
-- ---------------------------------------------------------------------------
create or replace function public.wellhub_staff_checkin(p_booking_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.wellhub_bookings;
  s public.class_sessions;
  c public.wellhub_checkins;
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  select * into b from public.wellhub_bookings where id = p_booking_id for update;
  if not found or b.session_id is null then perform public._fail('booking_not_found'); end if;
  if not public.can_staff_session(b.session_id) then perform public._fail('forbidden'); end if;
  select * into s from public.class_sessions where id = b.session_id;
  if now() < s.starts_at - interval '1 hour' then perform public._fail('too_early_to_check_in'); end if;
  if now() > s.ends_at + (case when public.is_admin() then interval '14 days' else interval '20 minutes' end) then
    perform public._fail('too_late_to_check_in');
  end if;
  if b.status = 'attended' then perform public._fail('already_checked_in'); end if;
  if b.status <> 'reserved' then perform public._fail('booking_not_active'); end if;

  update public.wellhub_bookings set status = 'attended', checked_in_at = now(), checked_in_by = auth.uid() where id = b.id;
  insert into public.wellhub_checkins (environment, event_id, wellhub_user_id, full_name, email, checked_in_at, booking_id, session_id, manual, marked_by)
  values (b.environment, 'manual-' || b.id, b.wellhub_user_id, b.full_name, b.email, now(), b.id, b.session_id, true, auth.uid())
  on conflict (environment, event_id) do update set checked_in_at = now(), marked_by = auth.uid(), validate_error = null
  returning * into c;
  perform public._audit('wellhub_checked_in_by_staff', 'wellhub_booking', b.id::text, jsonb_build_object('session_id', b.session_id));
  return jsonb_build_object('checkin_id', c.id, 'wellhub_user_id', b.wellhub_user_id, 'environment', b.environment);
end;
$$;

-- Undo a check-in made by hand that Wellhub hasn't validated (tapped the wrong person).
create or replace function public.wellhub_staff_undo_checkin(p_booking_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.wellhub_bookings;
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  select * into b from public.wellhub_bookings where id = p_booking_id for update;
  if not found or b.session_id is null then perform public._fail('booking_not_found'); end if;
  if not public.can_staff_session(b.session_id) then perform public._fail('forbidden'); end if;
  if b.status <> 'attended' or b.checked_in_by is null then perform public._fail('only_manual_check_ins'); end if;
  if exists (select 1 from public.wellhub_checkins where booking_id = b.id and validated_at is not null) then
    perform public._fail('already_confirmed_by_wellhub');
  end if;
  delete from public.wellhub_checkins where booking_id = b.id and manual;
  update public.wellhub_bookings set status = 'reserved', checked_in_at = null, checked_in_by = null where id = b.id;
  perform public._audit('wellhub_check_in_undone', 'wellhub_booking', b.id::text, '{}'::jsonb);
end;
$$;

-- Admin cancels a Wellhub booking. Checked first (prepare), then Wellhub is told, then it is applied:
-- the booking is never cancelled here if Wellhub didn't accept the cancellation.
create or replace function public.wellhub_admin_cancel_prepare(p_booking_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.wellhub_bookings;
begin
  if not public.is_admin() then perform public._fail('forbidden'); end if;
  select * into b from public.wellhub_bookings where id = p_booking_id;
  if not found then perform public._fail('booking_not_found'); end if;
  if b.status <> 'reserved' then perform public._fail('booking_not_active'); end if;
  return jsonb_build_object('booking_number', b.booking_number, 'environment', b.environment, 'walk_in', b.walk_in);
end;
$$;

create or replace function public.wellhub_admin_cancel_apply(p_booking_id uuid, p_by uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.wellhub_bookings;
begin
  select * into b from public.wellhub_bookings where id = p_booking_id for update;
  if not found then perform public._fail('booking_not_found'); end if;
  if b.status <> 'reserved' then return jsonb_build_object('status', b.status, 'repeat', true); end if;
  if b.holds_spot and b.session_id is not null then
    update public.class_sessions set booked_count = greatest(booked_count - 1, 0) where id = b.session_id;
  end if;
  update public.wellhub_bookings set status = 'cancelled_by_studio', holds_spot = false, cancelled_at = now(),
    cancelled_by = p_by, cancel_reason = nullif(left(btrim(p_reason), 300), '')
  where id = b.id;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (p_by, 'wellhub_booking_cancelled_by_studio', 'wellhub_booking', b.id::text, jsonb_build_object('reason', p_reason, 'session_id', b.session_id));
  return jsonb_build_object('status', 'cancelled_by_studio', 'session_id', b.session_id, 'repeat', false);
end;
$$;

revoke execute on function public.admin_set_wellhub_rate(date, int, text), public.admin_set_wellhub_payout(date, int, int, text),
  public._wellhub_rate_on(date), public.wellhub_staff_checkin(uuid), public.wellhub_staff_undo_checkin(uuid),
  public.wellhub_admin_cancel_prepare(uuid), public.wellhub_admin_cancel_apply(uuid, uuid, text) from public, anon;
grant execute on function public.admin_set_wellhub_rate(date, int, text), public.admin_set_wellhub_payout(date, int, int, text),
  public.wellhub_staff_checkin(uuid), public.wellhub_staff_undo_checkin(uuid), public.wellhub_admin_cancel_prepare(uuid)
  to authenticated;
revoke execute on function public._wellhub_rate_on(date), public.wellhub_admin_cancel_apply(uuid, uuid, text) from authenticated;
grant execute on function public.wellhub_admin_cancel_apply(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Class list: Wellhub guests with how they checked in and whether Wellhub confirmed it.
-- ---------------------------------------------------------------------------
create or replace function public.staff_roster(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  perform public._require_staff_dob();
  v := public._staff_roster(p_session_id);
  v := jsonb_set(v, '{bookings}', coalesce((
    select jsonb_agg(case when b.staff_free then x.e || '{"kind": "staff"}'::jsonb else x.e end order by x.ord)
    from jsonb_array_elements(v -> 'bookings') with ordinality x(e, ord)
    left join public.bookings b on b.id = (x.e ->> 'booking_id')::uuid
  ), '[]'::jsonb));
  return v || jsonb_build_object('wellhub', coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', wb.id, 'full_name', coalesce(wb.full_name, 'Wellhub member'), 'status', wb.status,
        'checked_in_at', wb.checked_in_at, 'booked_at', wb.requested_at, 'environment', wb.environment, 'walk_in', wb.walk_in,
        'manual', wb.checked_in_by is not null,
        'confirmed', c.validated_at is not null,
        'confirm_error', case when c.validated_at is null then c.validate_error end)
      order by wb.full_name)
    from public.wellhub_bookings wb
    left join lateral (select validated_at, validate_error from public.wellhub_checkins
                        where booking_id = wb.id order by created_at desc limit 1) c on true
    where wb.session_id = p_session_id and wb.holds_spot
  ), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- The Wellhub report. Bookings are counted by the date of their class, check-ins by the day they
-- happened (studio time). Money (rates, estimates, payouts, what converted members spent) only for
-- finance admins. p_env: 'production' (live) or 'sandbox' (tests).
-- ---------------------------------------------------------------------------
create or replace function public.admin_wellhub_report(p_from date, p_to date, p_env text default 'production')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_fin boolean := public.can_view_finance();
  v_tz text := coalesce((select timezone from public.app_settings limit 1), 'Europe/Dublin');
  v jsonb;
begin
  if not public.is_admin() then perform public._fail('forbidden'); end if;
  if p_from is null or p_to is null or p_to < p_from then perform public._fail('invalid_dates'); end if;
  if p_env not in ('sandbox', 'production') then perform public._fail('invalid_environment'); end if;

  -- Working sets for this call (dropped at the end of the transaction, or here if called twice in one).
  drop table if exists _wb, _wc, _wu;
  create temporary table _wb on commit drop as
    select wb.*, s.title, s.starts_at, s.ends_at, s.capacity, s.style_id, ds.name style_name,
           i.full_name instructor_name, coalesce(s.starts_at, wb.requested_at) class_at,
           (wb.status = 'reserved' and s.ends_at < now()) no_show,
           (wb.status = 'reserved' and (s.ends_at is null or s.ends_at >= now())) upcoming
      from public.wellhub_bookings wb
      left join public.class_sessions s on s.id = wb.session_id
      left join public.dance_styles ds on ds.id = s.style_id
      left join public.instructors i on i.id = s.instructor_id
     where wb.environment = p_env
       and public._local_date(coalesce(s.starts_at, wb.requested_at)) between p_from and p_to;

  create temporary table _wc on commit drop as
    select c.*, public._local_date(c.checked_in_at) as day, public._wellhub_rate_on(public._local_date(c.checked_in_at)) as rate
      from public.wellhub_checkins c
     where c.environment = p_env and public._local_date(c.checked_in_at) between p_from and p_to;

  -- Everyone seen in the period, with their whole Wellhub history (for new / returning / converted).
  create temporary table _wu on commit drop as
    with ids as (select wellhub_user_id from _wb union select wellhub_user_id from _wc),
    hist as (
      select x.wellhub_user_id,
        max(x.full_name) full_name, max(x.email) email,
        min(x.at) first_seen, max(x.at) last_seen
      from (select wellhub_user_id, full_name, email, coalesce(checked_in_at, requested_at) at from public.wellhub_bookings where environment = p_env
            union all
            select wellhub_user_id, full_name, email, checked_in_at from public.wellhub_checkins where environment = p_env) x
      where x.wellhub_user_id in (select wellhub_user_id from ids)
      group by x.wellhub_user_id
    )
    select h.*, p.id profile_id,
      (select coalesce(sum(pay.amount_cents), 0) from public.payments pay
        where pay.user_id = p.id and pay.status = 'succeeded' and not pay.is_test and pay.amount_cents > 0 and pay.created_at > h.first_seen) spent_after_cents,
      (select count(*) from public.payments pay
        where pay.user_id = p.id and pay.status = 'succeeded' and not pay.is_test and pay.amount_cents > 0 and pay.created_at > h.first_seen) purchases_after
    from hist h
    left join public.profiles p on h.email is not null and lower(p.email) = lower(h.email);

  v := jsonb_build_object(
    'environment', p_env, 'from', p_from, 'to', p_to, 'can_see_money', v_fin,
    'environments', (select coalesce(jsonb_agg(distinct environment), '[]') from public.wellhub_bookings),

    'summary', (select jsonb_build_object(
        'requests', count(*) filter (where not walk_in),
        'accepted', count(*) filter (where answer = 'RESERVED' and not walk_in),
        'rejected', count(*) filter (where answer = 'REJECTED'),
        'rejected_reasons', (select coalesce(jsonb_object_agg(reject_reason, n), '{}') from
            (select reject_reason, count(*) n from _wb where answer = 'REJECTED' group by reject_reason) r),
        'cancelled', count(*) filter (where status = 'cancelled'),
        'late_cancelled', count(*) filter (where status = 'late_cancelled'),
        'cancelled_by_studio', count(*) filter (where status = 'cancelled_by_studio'),
        'expired', count(*) filter (where status = 'expired'),
        'attended', count(*) filter (where status = 'attended'),
        'walk_ins', count(*) filter (where walk_in),
        'checked_in_by_staff', count(*) filter (where status = 'attended' and checked_in_by is not null),
        'no_shows', count(*) filter (where no_show),
        'upcoming', count(*) filter (where upcoming),
        'avg_hours_booked_ahead', round((avg(extract(epoch from starts_at - requested_at) / 3600) filter (where not walk_in and answer = 'RESERVED'))::numeric, 1),
        'unique_users', (select count(*) from _wu),
        'new_users', (select count(*) from _wu where public._local_date(first_seen) between p_from and p_to),
        'returning_users', (select count(*) from (select wellhub_user_id from _wb where status = 'attended' group by 1 having count(*) > 1) r),
        'already_members', (select count(*) from _wu where profile_id is not null),
        'became_members', (select count(*) from _wu where purchases_after > 0),
        'visits', (select count(*) from _wc where booking_id is not null),
        'visits_confirmed', (select count(*) from _wc where validated_at is not null),
        'visits_unconfirmed', (select count(*) from _wc where booking_id is not null and validated_at is null),
        'checkins_not_matched', (select count(*) from _wc where booking_id is null),
        'checkins_not_matched_reasons', (select coalesce(jsonb_object_agg(coalesce(unmatched_reason, 'unknown'), n), '{}') from
            (select unmatched_reason, count(*) n from _wc where booking_id is null group by 1) r),
        -- Share of everyone who came to class in the period.
        'member_attendance', (select count(*) from public.bookings b join public.class_sessions s on s.id = b.session_id
            where b.status = 'attended' and public._local_date(s.starts_at) between p_from and p_to),
        'classes_with_wellhub', count(distinct session_id) filter (where holds_spot or status = 'attended'),
        'classes_listed', (select count(*) from public.wellhub_slots ws join public.class_sessions s on s.id = ws.session_id
            where ws.environment = p_env and public._local_date(s.starts_at) between p_from and p_to)
      ) from _wb),

    'by_style', (select coalesce(jsonb_agg(r order by r.attended desc, r.style), '[]') from (
        select coalesce(style_name, '—') style, count(distinct session_id) classes,
          count(*) filter (where answer = 'RESERVED') booked, count(*) filter (where status = 'attended') attended,
          count(*) filter (where walk_in) walk_ins, count(*) filter (where no_show) no_shows,
          count(*) filter (where status = 'late_cancelled') late_cancelled, count(*) filter (where status = 'cancelled') cancelled,
          count(*) filter (where answer = 'REJECTED') rejected
        from _wb group by 1) r),

    'by_teacher', (select coalesce(jsonb_agg(r order by r.attended desc, r.teacher), '[]') from (
        select coalesce(instructor_name, 'No teacher set') teacher, count(distinct session_id) classes,
          count(*) filter (where answer = 'RESERVED') booked, count(*) filter (where status = 'attended') attended,
          count(*) filter (where walk_in) walk_ins, count(*) filter (where no_show) no_shows
        from _wb where session_id is not null group by 1) r),

    'by_slot', (select coalesce(jsonb_agg(r order by r.weekday, r.time), '[]') from (
        select extract(isodow from starts_at at time zone v_tz)::int as weekday,
          to_char(starts_at at time zone v_tz, 'HH24:MI') as time, coalesce(style_name, '—') style,
          count(distinct session_id) classes, count(*) filter (where answer = 'RESERVED') booked,
          count(*) filter (where status = 'attended') attended, count(*) filter (where no_show) no_shows
        from _wb where session_id is not null group by 1, 2, 3) r),

    'by_month', (select coalesce(jsonb_agg(r order by r.month), '[]') from (
        select m.month,
          (select count(*) from _wb where date_trunc('month', public._local_date(class_at))::date = m.month and answer = 'RESERVED') booked,
          (select count(*) from _wb where date_trunc('month', public._local_date(class_at))::date = m.month and status = 'attended') attended,
          (select count(*) from _wb where date_trunc('month', public._local_date(class_at))::date = m.month and no_show) no_shows,
          (select count(*) from _wb where date_trunc('month', public._local_date(class_at))::date = m.month and status = 'late_cancelled') late_cancelled,
          (select count(*) from _wc where date_trunc('month', day)::date = m.month and validated_at is not null) visits_confirmed,
          (select count(distinct wellhub_user_id) from _wc where date_trunc('month', day)::date = m.month and booking_id is not null) unique_users,
          case when v_fin then (select sum(rate) from _wc where date_trunc('month', day)::date = m.month and validated_at is not null) end estimated_cents,
          case when v_fin then (select count(*) from _wc where date_trunc('month', day)::date = m.month and validated_at is not null and rate is null) end visits_without_rate,
          case when v_fin then (select amount_cents from public.wellhub_payouts where month = m.month) end payout_cents,
          case when v_fin then (select visits_paid from public.wellhub_payouts where month = m.month) end payout_visits,
          case when v_fin then (select note from public.wellhub_payouts where month = m.month) end payout_note
        from (select distinct date_trunc('month', d)::date as month from generate_series(p_from, p_to, interval '1 day') d) m) r),

    'classes', (select coalesce(jsonb_agg(r order by r.starts_at desc), '[]') from (
        select session_id, min(title) title, min(starts_at) starts_at, min(instructor_name) teacher, min(style_name) style,
          min(capacity) capacity, (select booked_count from public.class_sessions where id = session_id) booked_total,
          count(*) filter (where answer = 'RESERVED') wellhub_booked, count(*) filter (where status = 'attended') attended,
          count(*) filter (where walk_in) walk_ins, count(*) filter (where no_show) no_shows,
          count(*) filter (where status in ('cancelled', 'late_cancelled')) cancelled, count(*) filter (where answer = 'REJECTED') rejected
        from _wb where session_id is not null group by session_id) r),

    'users', (select coalesce(jsonb_agg(r order by r.visits desc, r.last_seen desc), '[]') from (
        select u.wellhub_user_id, coalesce(u.full_name, 'Wellhub member') full_name, u.email, u.first_seen, u.last_seen,
          public._local_date(u.first_seen) between p_from and p_to is_new,
          (select count(*) from _wb b where b.wellhub_user_id = u.wellhub_user_id and b.status = 'attended') visits,
          (select count(*) from _wb b where b.wellhub_user_id = u.wellhub_user_id and b.answer = 'RESERVED') bookings,
          (select count(*) from _wb b where b.wellhub_user_id = u.wellhub_user_id and b.walk_in) walk_ins,
          (select count(*) from _wb b where b.wellhub_user_id = u.wellhub_user_id and b.no_show) no_shows,
          (select count(*) from _wb b where b.wellhub_user_id = u.wellhub_user_id and b.status = 'late_cancelled') late_cancelled,
          (select b.style_name from _wb b where b.wellhub_user_id = u.wellhub_user_id and b.status = 'attended' and b.style_name is not null
             group by b.style_name order by count(*) desc, b.style_name limit 1) favourite_style,
          u.profile_id, u.purchases_after > 0 became_member,
          case when v_fin then u.spent_after_cents end spent_after_cents
        from _wu u) r),

    'bookings', (select coalesce(jsonb_agg(r order by r.class_at desc, r.requested_at desc), '[]') from (
        select id, booking_number, wellhub_user_id, coalesce(full_name, 'Wellhub member') full_name, email, title, class_at, style_name style,
          instructor_name teacher, status, case when no_show then 'no_show' when upcoming then 'upcoming' else status end shown_status,
          walk_in, answer, reject_reason, requested_at, answered_at, answer_error, answer_attempts, cancelled_at, cancel_reason,
          checked_in_at, checked_in_by is not null checked_in_by_staff
        from _wb limit 1000) r),

    'checkins', (select coalesce(jsonb_agg(r order by r.checked_in_at desc), '[]') from (
        select c.id, c.wellhub_user_id, coalesce(c.full_name, 'Wellhub member') full_name, c.checked_in_at, c.booking_id, s.title,
          s.starts_at, c.manual, c.validated_at, c.validate_error, c.unmatched_reason,
          case when v_fin and c.validated_at is not null then c.rate end rate_cents
        from _wc c left join public.class_sessions s on s.id = c.session_id limit 1000) r),

    'finance', case when v_fin then jsonb_build_object(
        'estimated_cents', (select sum(rate) from _wc where validated_at is not null),
        'visits_without_rate', (select count(*) from _wc where validated_at is not null and rate is null),
        'payouts_cents', (select sum(amount_cents) from public.wellhub_payouts where month between date_trunc('month', p_from)::date and p_to),
        'converted_spend_cents', (select coalesce(sum(spent_after_cents), 0) from _wu where purchases_after > 0),
        'rates', (select coalesce(jsonb_agg(jsonb_build_object('valid_from', valid_from, 'visit_cents', visit_cents, 'note', note) order by valid_from desc), '[]') from public.wellhub_rates)
      ) end,

    -- What needs a look, whatever the dates chosen.
    'attention', jsonb_build_object(
      'last_sync_at', (select max(synced_at) from public.wellhub_slots where environment = p_env),
      'last_event_at', (select max(received_at) from public.wellhub_events where environment = p_env),
      'slots_listed', (select count(*) from public.wellhub_slots ws join public.class_sessions s on s.id = ws.session_id
                        where ws.environment = p_env and s.starts_at > now()),
      'answers_failed', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'booking_number', booking_number,
                            'requested_at', requested_at, 'status', status, 'error', answer_error) order by requested_at desc), '[]')
                         from public.wellhub_bookings where environment = p_env and answered_at is null and answer_error is not null
                           and requested_at > now() - interval '7 days'),
      'visits_not_confirmed', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'full_name', c.full_name, 'checked_in_at', c.checked_in_at,
                            'title', s.title, 'manual', c.manual, 'error', c.validate_error) order by c.checked_in_at desc), '[]')
                         from public.wellhub_checkins c left join public.class_sessions s on s.id = c.session_id
                         where c.environment = p_env and c.booking_id is not null and c.validated_at is null
                           and c.checked_in_at > now() - interval '7 days'),
      'checkins_not_matched', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'checked_in_at', checked_in_at,
                            'reason', unmatched_reason) order by checked_in_at desc), '[]')
                         from public.wellhub_checkins where environment = p_env and booking_id is null and checked_in_at > now() - interval '7 days'),
      'events_unhandled', (select count(*) from public.wellhub_events where environment = p_env and outcome is null
                            and received_at < now() - interval '5 minutes' and received_at > now() - interval '7 days')
    )
  );

  -- Managers see Wellhub users' names but not their emails or Drop accounts.
  if not v_fin then
    v := jsonb_set(v, '{users}', (select coalesce(jsonb_agg(e - 'email' - 'profile_id' - 'spent_after_cents'), '[]') from jsonb_array_elements(v -> 'users') e));
    v := jsonb_set(v, '{bookings}', (select coalesce(jsonb_agg(e - 'email'), '[]') from jsonb_array_elements(v -> 'bookings') e));
  end if;
  return v;
end;
$$;

revoke execute on function public.admin_wellhub_report(date, date, text) from public, anon;
grant execute on function public.admin_wellhub_report(date, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- How long Wellhub data is kept (Privacy Policy, "Wellhub members"):
--  * raw webhook messages: 90 days (enough to investigate a problem);
--  * Wellhub users' names and emails: 12 months after the class or visit, then removed;
--  * the rest (Wellhub ID, dates, what happened): 6 years, as accounting records for Wellhub payouts.
-- Runs daily.
-- ---------------------------------------------------------------------------
create or replace function public.wellhub_cleanup()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n_events int; n_names int; n_names2 int; n_old int; n_old2 int;
begin
  delete from public.wellhub_events where received_at < now() - interval '90 days';
  get diagnostics n_events = row_count;

  update public.wellhub_bookings wb set full_name = null, email = null
   where (wb.full_name is not null or wb.email is not null)
     and coalesce((select s.ends_at from public.class_sessions s where s.id = wb.session_id), wb.requested_at) < now() - interval '12 months';
  get diagnostics n_names = row_count;
  update public.wellhub_checkins set full_name = null, email = null
   where (full_name is not null or email is not null) and checked_in_at < now() - interval '12 months';
  get diagnostics n_names2 = row_count;

  delete from public.wellhub_checkins where checked_in_at < now() - interval '6 years';
  get diagnostics n_old = row_count;
  delete from public.wellhub_bookings where requested_at < now() - interval '6 years';
  get diagnostics n_old2 = row_count;

  return jsonb_build_object('events', n_events, 'names_removed', n_names + n_names2, 'deleted', n_old + n_old2);
end;
$$;
revoke all on function public.wellhub_cleanup() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule('drop-wellhub-cleanup') from cron.job where jobname = 'drop-wellhub-cleanup'$q$;
    execute $q$select cron.schedule('drop-wellhub-cleanup', '41 3 * * *', 'select public.wellhub_cleanup()')$q$;
  end if;
end $$;
