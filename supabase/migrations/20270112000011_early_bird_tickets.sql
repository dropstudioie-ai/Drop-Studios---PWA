-- Early-bird tickets for workshops: the first N tickets sell at a lower price, then the full price applies.
-- ticket_price_cents stays the price a buyer pays right now (checkout, timetable and receipts keep using it);
-- a trigger on bookings moves it between the early and the full price as tickets are taken or released.

alter table public.class_sessions
  add column if not exists early_ticket_price_cents int check (early_ticket_price_cents is null or early_ticket_price_cents >= 0),
  add column if not exists early_ticket_limit int check (early_ticket_limit is null or early_ticket_limit > 0),
  add column if not exists full_ticket_price_cents int check (full_ticket_price_cents is null or full_ticket_price_cents >= 0);

-- Tickets taken on a session: paid ones and those in checkout right now (held for 5 minutes).
create or replace function public._tickets_taken(p_session_id uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.bookings
  where session_id = p_session_id and status in ('pending_payment', 'booked', 'attended', 'no_show');
$$;

create or replace function public._sync_early_bird(p_session_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.class_sessions s
     set ticket_price_cents = case when public._tickets_taken(s.id) < s.early_ticket_limit
                                   then s.early_ticket_price_cents else s.full_ticket_price_cents end
   where s.id = p_session_id and s.early_ticket_limit is not null
     and s.early_ticket_price_cents is not null and s.full_ticket_price_cents is not null;
end;
$$;

create or replace function public._bookings_early_bird()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._sync_early_bird(coalesce(new.session_id, old.session_id));
  if tg_op = 'UPDATE' and old.session_id is distinct from new.session_id then
    perform public._sync_early_bird(old.session_id);
  end if;
  return null;
end;
$$;

drop trigger if exists bookings_early_bird on public.bookings;
create trigger bookings_early_bird
  after insert or delete or update of status, session_id on public.bookings
  for each row execute function public._bookings_early_bird();

revoke all on function public._tickets_taken(uuid), public._sync_early_bird(uuid), public._bookings_early_bird() from public, anon, authenticated;

-- The timetable also says whether early-bird tickets are left (a count only for early-bird sessions).
create or replace function public.timetable(p_from timestamp with time zone default null::timestamp with time zone, p_to timestamp with time zone default null::timestamp with time zone, p_session_id uuid default null::uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'template_id', s.template_id, 'title', s.title,
      'style_id', s.style_id, 'instructor_id', s.instructor_id,
      'starts_at', s.starts_at, 'ends_at', s.ends_at, 'level', s.level, 'room', s.room,
      'is_special', s.is_special, 'ticket_price_cents', s.ticket_price_cents,
      'member_ticket_price_cents', s.member_ticket_price_cents,
      'early_ticket_price_cents', s.early_ticket_price_cents,
      'full_ticket_price_cents', s.full_ticket_price_cents,
      'early_tickets_left', case when s.early_ticket_limit is not null
                                 then greatest(s.early_ticket_limit - public._tickets_taken(s.id), 0) end,
      'status', s.status, 'cancel_reason', s.cancel_reason,
      'availability', public._availability(s.capacity, s.booked_count),
      'style', (select jsonb_build_object('id', d.id, 'name', d.name, 'color', d.color, 'slug', d.slug)
                from public.dance_styles d where d.id = s.style_id),
      'instructor', (select jsonb_build_object('id', i.id, 'full_name', i.full_name)
                     from public.instructors i where i.id = s.instructor_id),
      'event', (select jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title, 'description', e.description,
                  'dress_code', e.dress_code, 'artwork_path', e.artwork_path,
                  'emoji', (select emoji from public.important_dates where id = e.important_date_id))
                from public.studio_events e where e.session_id = s.id and e.status = 'published' limit 1)
    ) order by s.starts_at), '[]'::jsonb)
  from public.class_sessions s
  where (p_session_id is not null and s.id = p_session_id)
     or (p_session_id is null and s.starts_at >= p_from and s.starts_at < p_to
         and p_to - p_from <= interval '62 days');
$function$;
