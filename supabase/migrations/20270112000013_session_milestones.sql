-- Booking milestones: tell an admin when a class reaches a number of paid bookings
-- (e.g. "early-bird tickets sold out", "25 booked"). Each milestone fires once.

create table if not exists public.session_milestones (
  session_id uuid not null references public.class_sessions(id) on delete cascade,
  threshold int not null check (threshold > 0),
  label text not null,
  notify_user uuid not null references public.profiles(id) on delete cascade,
  fired_at timestamptz,
  primary key (session_id, threshold)
);
alter table public.session_milestones enable row level security;
create policy session_milestones_admin on public.session_milestones
  for all using (public.is_admin()) with check (public.is_admin());

create or replace function public._check_session_milestones()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session uuid := coalesce(new.session_id, old.session_id);
  v_paid int;
  s public.class_sessions;
  m record;
begin
  if not exists (select 1 from public.session_milestones where session_id = v_session and fired_at is null) then
    return null;
  end if;
  select count(*) into v_paid from public.bookings
  where session_id = v_session and status in ('booked', 'attended');
  select * into s from public.class_sessions where id = v_session;

  for m in
    update public.session_milestones set fired_at = now()
    where session_id = v_session and fired_at is null and threshold <= v_paid
    returning *
  loop
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    values (m.notify_user, 'studio_message', jsonb_build_object(
      'subject', format('🎉 %s: %s', s.title, m.label),
      'body', format(E'%s: %s.\n\n%s paid bookings so far, %s of %s places left.',
        s.title, m.label, v_paid, greatest(s.capacity - v_paid, 0), s.capacity),
      'url', '/admin/bookings',
      'signoff', 'Drop app'),
      format('milestone:%s:%s', v_session, m.threshold))
    on conflict (dedupe_key) do nothing;
  end loop;
  return null;
end;
$$;

drop trigger if exists bookings_milestones on public.bookings;
create trigger bookings_milestones
  after insert or update of status on public.bookings
  for each row execute function public._check_session_milestones();
