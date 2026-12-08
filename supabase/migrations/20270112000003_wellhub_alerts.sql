-- Wellhub: tell the studio owner (admins with finance access, by email and app notification) when
-- something needs fixing, so nobody has to remember to look at Admin → Wellhub. Live (production) only.
--   • A booking we couldn't answer: Wellhub turns it down by itself after 15 minutes. One alert per booking.
--   • The timetable hasn't reached Wellhub for over an hour. At most one alert a day.
--   • Visits Wellhub hasn't confirmed (not paid) and check-ins that weren't counted. At most one summary a day.
-- Runs every 15 minutes from pg_cron, separately from wellhub-sync, so it also notices if the sync stops.

-- Each wellhub-sync run records how it went.
create table public.wellhub_status (
  environment text primary key check (environment in ('production', 'sandbox')),
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
alter table public.wellhub_status enable row level security;
revoke all on public.wellhub_status from anon, authenticated;
grant select on public.wellhub_status to authenticated;
create policy wellhub_status_admin on public.wellhub_status for select to authenticated using (public.is_admin());

create or replace function public.wellhub_sync_ran(p_env text, p_ok boolean, p_error text default null)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.wellhub_status (environment, last_run_at, last_ok_at, last_error, updated_at)
  values (p_env, now(), case when p_ok then now() end, case when p_ok then null else left(p_error, 500) end, now())
  on conflict (environment) do update set
    last_run_at = now(),
    last_ok_at = case when p_ok then now() else public.wellhub_status.last_ok_at end,
    last_error = case when p_ok then null else left(p_error, 500) end,
    updated_at = now();
$$;
revoke all on function public.wellhub_sync_ran(text, boolean, text) from public, anon, authenticated;
grant execute on function public.wellhub_sync_ran(text, boolean, text) to service_role;

create or replace function public.wellhub_alerts()
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tz text := coalesce((select timezone from public.app_settings limit 1), 'Europe/Dublin');
  v_today text := to_char(now() at time zone v_tz, 'YYYY-MM-DD');
  v_n int := 0;
  r record;
  s public.wellhub_status;
  v_unconfirmed jsonb;
  v_uncounted jsonb;
begin
  -- 1. Booking requests we couldn't answer.
  for r in
    select b.id, b.full_name, b.requested_at, b.answer_error, b.status, c.title, c.starts_at
    from public.wellhub_bookings b left join public.class_sessions c on c.id = b.session_id
    where b.environment = 'production' and b.answered_at is null and not b.walk_in
      and b.requested_at < now() - interval '5 minutes' and b.requested_at > now() - interval '2 days'
  loop
    perform public._assistant_notify_owner('wellhub_alert', jsonb_build_object('problem', 'answer_failed',
      'name', r.full_name, 'title', r.title, 'starts_at', r.starts_at, 'requested_at', r.requested_at,
      'expired', r.status = 'expired', 'error', r.answer_error), 'wellhub_answer:' || r.id);
    v_n := v_n + 1;
  end loop;

  -- 2. The sync has stopped (or keeps failing).
  select * into s from public.wellhub_status where environment = 'production';
  if found and coalesce(s.last_ok_at, s.last_run_at) < now() - interval '1 hour' then
    perform public._assistant_notify_owner('wellhub_alert', jsonb_build_object('problem', 'sync_stopped',
      'last_ok_at', s.last_ok_at, 'last_run_at', s.last_run_at, 'error', s.last_error), 'wellhub_sync:' || v_today);
    v_n := v_n + 1;
  end if;

  -- 3. Daily summary: visits not confirmed by Wellhub, and check-ins not counted (last 3 days).
  select coalesce(jsonb_agg(jsonb_build_object('name', x.full_name, 'title', x.title, 'at', x.checked_in_at, 'manual', x.manual, 'error', x.validate_error)
           order by x.checked_in_at), '[]')
    into v_unconfirmed
  from (select k.full_name, c.title, k.checked_in_at, k.manual, k.validate_error
        from public.wellhub_checkins k left join public.class_sessions c on c.id = k.session_id
        where k.environment = 'production' and k.booking_id is not null and k.validated_at is null
          and k.created_at between now() - interval '3 days' and now() - interval '2 hours') x;
  select coalesce(jsonb_agg(jsonb_build_object('name', x.full_name, 'at', x.checked_in_at, 'reason', x.unmatched_reason)
           order by x.checked_in_at), '[]')
    into v_uncounted
  from (select k.full_name, k.checked_in_at, k.unmatched_reason
        from public.wellhub_checkins k
        where k.environment = 'production' and k.unmatched_reason is not null
          and k.created_at between now() - interval '3 days' and now() - interval '2 hours') x;
  if jsonb_array_length(v_unconfirmed) + jsonb_array_length(v_uncounted) > 0 then
    perform public._assistant_notify_owner('wellhub_alert', jsonb_build_object('problem', 'daily',
      'unconfirmed', v_unconfirmed, 'uncounted', v_uncounted), 'wellhub_daily:' || v_today);
    v_n := v_n + 1;
  end if;

  return v_n;
end;
$$;
revoke all on function public.wellhub_alerts() from public, anon, authenticated;
grant execute on function public.wellhub_alerts() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule('drop-wellhub-alerts') from cron.job where jobname = 'drop-wellhub-alerts'$q$;
    execute $q$select cron.schedule('drop-wellhub-alerts', '7,22,37,52 * * * *', 'select public.wellhub_alerts()')$q$;
  end if;
end $$;
