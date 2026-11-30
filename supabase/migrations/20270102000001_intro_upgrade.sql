-- Intro Offer finished: about an hour after their last intro class, and again the next day if they haven't
-- picked a plan, members are offered a monthly plan with one-tap links. (Only to members who get emails.)
create or replace function public.intro_upgrade_jobs()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare n_first int; n_next int; v_plans jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'price_cents', price_cents, 'classes', class_count, 'highlight', highlight) order by price_cents), '[]')
  into v_plans from public.membership_plans where is_active and code in ('single-4', 'multi-5', 'multi-8');

  with done as (
    select m.id, m.user_id, m.plan_name, max(s.ends_at) last_end
    from public.memberships m
    join public.bookings b on b.membership_id = m.id and b.status in ('booked', 'attended', 'no_show')
    join public.class_sessions s on s.id = b.session_id
    join public.profiles p on p.id = m.user_id and p.notify_email
    where m.plan_name ilike '%intro%' and m.classes_remaining = 0 and m.admin_status = 'valid'
    group by m.id, m.user_id, m.plan_name
    having max(s.ends_at) <= now()   -- no intro class still to come
  ), fresh as (
    select d.* from done d
    where not exists (select 1 from public.memberships o where o.user_id = d.user_id and o.id <> d.id and o.created_at > d.last_end - interval '7 days' and o.plan_name not ilike '%intro%')
      and not exists (select 1 from public.member_subscriptions s where s.user_id = d.user_id and s.status in ('active', 'past_due', 'cancel_scheduled'))
  ), first_msg as (
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    select f.user_id, 'intro_finished', jsonb_build_object('plan_name', f.plan_name, 'plans', v_plans), 'intro_finished:' || f.id
    from fresh f where f.last_end between now() - interval '6 hours' and now() - interval '30 minutes'
    on conflict (dedupe_key) do nothing returning 1
  ), next_msg as (
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    select f.user_id, 'intro_upgrade_followup', jsonb_build_object('plan_name', f.plan_name, 'plans', v_plans), 'intro_followup:' || f.id
    from fresh f where f.last_end between now() - interval '48 hours' and now() - interval '22 hours'
    on conflict (dedupe_key) do nothing returning 1
  )
  select (select count(*) from first_msg), (select count(*) from next_msg) into n_first, n_next;
  return jsonb_build_object('intro_finished', n_first, 'intro_followup', n_next);
end;
$$;
revoke all on function public.intro_upgrade_jobs() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'drop-intro-upgrade';
    perform cron.schedule('drop-intro-upgrade', '7 * * * *', 'select public.intro_upgrade_jobs()');
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.retention_jobs()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  cfg public.app_settings := (select x from public.app_settings x limit 1);
  today date := public._local_date(now());
  n_pack int; n_back int := 0;
begin
  -- Pack ending: a one-off pack (not a monthly plan) that ends within N days or has no classes left,
  -- for members with nothing else running.
  with ending as (
    select m.* from public.memberships m
    where m.subscription_id is null and m.plan_name not in ('Class credit')
      and m.expires_at > now() and (m.expires_at <= now() + make_interval(days => cfg.pack_ending_days) or m.classes_remaining = 0)
      and not (m.plan_name ilike '%intro%' and m.classes_remaining = 0)   -- finished Intro Offers get the intro upgrade messages instead
      and not exists (select 1 from public.memberships o where o.user_id = m.user_id and o.id <> m.id and o.expires_at > m.expires_at and o.classes_remaining > 0)
      and not exists (select 1 from public.member_subscriptions s where s.user_id = m.user_id and s.status in ('active', 'past_due', 'cancel_scheduled'))
  )
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  select e.user_id, 'pack_ending', jsonb_build_object('plan_name', e.plan_name, 'expires_at', e.expires_at, 'classes_remaining', e.classes_remaining),
    'pack_ending:' || e.id
  from ending e join public.profiles p on p.id = e.user_id and p.role = 'customer'
  on conflict (dedupe_key) do nothing;
  get diagnostics n_pack = row_count;

  -- Win-back: booked before, nothing in the last N days and nothing coming up. Once a month at most.
  if cfg.winback_from is not null and today >= cfg.winback_from then
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    select p.id, 'winback', jsonb_build_object('last_class', (select max(s.starts_at) from public.bookings b join public.class_sessions s on s.id = b.session_id
        where b.user_id = p.id and b.status in ('attended', 'booked'))),
      'winback:' || p.id || ':' || to_char(today, 'YYYY-MM')
    from public.profiles p
    where p.role = 'customer' and p.notify_email
      and exists (select 1 from public.bookings b where b.user_id = p.id and b.status in ('attended', 'booked'))
      and not exists (select 1 from public.bookings b join public.class_sessions s on s.id = b.session_id
        where b.user_id = p.id and b.status in ('attended', 'booked', 'pending_payment') and s.starts_at > now() - make_interval(days => cfg.winback_days))
    on conflict (dedupe_key) do nothing;
    get diagnostics n_back = row_count;
  end if;
  perform public.plan_sale_jobs();
  return jsonb_build_object('pack_ending', n_pack, 'winback', n_back);
end;
$function$;
