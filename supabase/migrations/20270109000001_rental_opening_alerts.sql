-- Reminders to open the studio for rentals and regular hires that start when
-- the studio isn't already open for a class (early mornings, late nights,
-- Sundays, holiday breaks). Sent to the owner the day before and 2 hours before.

-- Who gets them. Empty = every admin.
alter table public.rental_settings
  add column if not exists opening_alerts_to uuid[] not null default '{}';

create or replace function public.queue_rental_opening_alerts()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count int;
  v_to uuid[];
begin
  select coalesce(nullif(opening_alerts_to, '{}'), (select array_agg(id) from public.profiles where role = 'admin'))
    into v_to from public.rental_settings limit 1;
  if v_to is null then
    select array_agg(id) into v_to from public.profiles where role = 'admin';
  end if;
  if v_to is null then return 0; end if;

  with upcoming as (
    -- One-off and regular rentals booked in the app
    select r.id, r.starts_at, r.ends_at, 'rental'::text as source,
           coalesce(nullif(r.group_name, ''), p.full_name, 'A renter') as who,
           p.full_name as renter, p.phone, r.purpose, r.people
    from public.rental_bookings r
    left join public.profiles p on p.id = r.user_id
    where r.status = 'confirmed'
      and r.starts_at > now() and r.starts_at <= now() + interval '24 hours'
    union all
    -- Regular hires reserved by the studio (blocks that aren't closures)
    select b.id, b.starts_at, b.ends_at, 'hire', b.title, null, null, null, null
    from public.rental_blocks b
    where b.title not ilike 'studio closed%'
      and b.starts_at > now() and b.starts_at <= now() + interval '24 hours'
  ), needs_opening as (
    -- The studio is already open when a class runs into the 30 minutes before.
    select u.*, case when u.starts_at <= now() + interval '2 hours' then 'two_hours' else 'day_before' end as phase
    from upcoming u
    where not exists (
      select 1 from public.class_sessions s
      where s.status = 'scheduled'
        and s.starts_at < u.starts_at
        and s.ends_at >= u.starts_at - interval '30 minutes')
  )
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  select a.uid, 'rental_opening',
         jsonb_build_object('phase', n.phase, 'source', n.source, 'who', n.who, 'renter', n.renter,
                            'phone', n.phone, 'purpose', n.purpose, 'people', n.people,
                            'starts_at', n.starts_at, 'ends_at', n.ends_at, 'booking_id', n.id),
         format('rentopen:%s:%s:%s', n.id, n.phase, a.uid)
  from needs_opening n
  cross join unnest(v_to) as a(uid)
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.queue_rental_opening_alerts() from public;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.schedule('drop-rental-opening-alerts', '*/5 * * * *', 'select public.queue_rental_opening_alerts()')$q$;
  end if;
end;
$$;
