-- Wellhub pays a studio for one visit per member per day (Access Control: one validated check-in a day),
-- so a Wellhub guest gets one Drop class a day (studio time zone):
--  * a booking request for another class on a day they already hold a spot is turned down
--    (reason one_class_a_day, sent to Wellhub as USAGE_RESTRICTION);
--  * a check-in without a booking (walk-in) on a day they already came to a class gets no spot.
-- A cancelled booking frees the day again. Both functions are otherwise as in 20270112000001_wellhub.sql.

create or replace function public.wellhub_request_booking(p_env text, p_booking_number text, p_slot_id bigint, p_class_id bigint,
  p_user_id text, p_name text, p_email text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.wellhub_bookings;
  m public.wellhub_slots;
  s public.class_sessions;
  v_reason text;
  v_tz text := coalesce((select timezone from public.app_settings limit 1), 'Europe/Dublin');
begin
  if coalesce(p_booking_number, '') = '' or coalesce(p_user_id, '') = '' then perform public._fail('wellhub_bad_request'); end if;
  select * into b from public.wellhub_bookings where environment = p_env and booking_number = p_booking_number;
  if found then
    return jsonb_build_object('booking_id', b.id, 'answer', b.answer, 'reason', b.reject_reason, 'session_id', b.session_id,
      'answered', b.answered_at is not null, 'repeat', true);
  end if;

  select * into m from public.wellhub_slots where environment = p_env and wellhub_slot_id = p_slot_id;
  if found and m.session_id is not null then
    select * into s from public.class_sessions where id = m.session_id for update;
  end if;

  v_reason := case
    when s.id is null then 'unknown_slot'
    when s.status <> 'scheduled' then 'class_cancelled'
    when s.starts_at <= now() then 'class_started'
    when exists (select 1 from public.wellhub_bookings x where x.environment = p_env and x.session_id = s.id
                 and x.wellhub_user_id = p_user_id and x.holds_spot) then 'already_booked'
    when s.booked_count >= s.capacity then 'class_full'
    -- Wellhub pays for one visit a day, so a guest gets one Drop class a day.
    when exists (select 1 from public.wellhub_bookings x join public.class_sessions xs on xs.id = x.session_id
                 where x.environment = p_env and x.wellhub_user_id = p_user_id and x.holds_spot and xs.id <> s.id
                   and (xs.starts_at at time zone v_tz)::date = (s.starts_at at time zone v_tz)::date) then 'one_class_a_day'
  end;

  insert into public.wellhub_bookings (environment, booking_number, session_id, wellhub_slot_id, wellhub_class_id, wellhub_user_id,
    full_name, email, status, holds_spot, reject_reason, answer)
  values (p_env, p_booking_number, s.id, p_slot_id, p_class_id, p_user_id, nullif(left(p_name, 120), ''), nullif(left(p_email, 200), ''),
    case when v_reason is null then 'reserved' else 'rejected' end, v_reason is null, v_reason,
    case when v_reason is null then 'RESERVED' else 'REJECTED' end)
  returning * into b;

  if v_reason is null then
    update public.class_sessions set booked_count = booked_count + 1 where id = s.id returning * into s;
  end if;

  return jsonb_build_object('booking_id', b.id, 'answer', b.answer, 'reason', v_reason, 'session_id', s.id,
    'answered', false, 'repeat', false);
end;
$$;

create or replace function public.wellhub_record_checkin(p_env text, p_event_id text, p_user_id text, p_name text, p_email text,
  p_product_id bigint, p_at timestamptz, p_booking_number text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.wellhub_checkins;
  b public.wellhub_bookings;
  s public.class_sessions;
  m public.wellhub_slots;
  v_reason text;
  v_walk_in boolean := false;
  v_tz text := coalesce((select timezone from public.app_settings limit 1), 'Europe/Dublin');
begin
  select * into c from public.wellhub_checkins where environment = p_env and event_id = p_event_id;
  if found then
    return jsonb_build_object('checkin_id', c.id, 'booking_id', c.booking_id, 'session_id', c.session_id,
      'matched', c.booking_id is not null, 'validated', c.validated_at is not null, 'reason', c.unmatched_reason,
      'walk_in', coalesce((select walk_in from public.wellhub_bookings where id = c.booking_id), false), 'repeat', true);
  end if;

  select wb.* into b
    from public.wellhub_bookings wb join public.class_sessions cs on cs.id = wb.session_id
   where wb.environment = p_env and wb.wellhub_user_id = p_user_id and wb.status in ('reserved', 'attended')
     and cs.status = 'scheduled'
     and p_at between cs.starts_at - interval '1 hour' and cs.ends_at
     and (p_booking_number is null or wb.booking_number = p_booking_number)
   order by (wb.status = 'reserved') desc, abs(extract(epoch from cs.starts_at - p_at))
   limit 1
   for update of wb;

  if b.id is null then
    -- Walk-in: the listed class running now that is nearest in time (it must be on Wellhub, so never a workshop).
    select cs.* into s
      from public.class_sessions cs
      join public.wellhub_slots ws on ws.session_id = cs.id and ws.environment = p_env
     where cs.status = 'scheduled' and not cs.is_special
       and p_at between cs.starts_at - interval '1 hour' and cs.ends_at
     order by abs(extract(epoch from cs.starts_at - p_at))
     limit 1
     for update of cs;
    if s.id is null then
      v_reason := 'no_class';
    elsif exists (select 1 from public.wellhub_bookings x join public.class_sessions xs on xs.id = x.session_id
                  where x.environment = p_env and x.wellhub_user_id = p_user_id and x.status = 'attended' and xs.id <> s.id
                    and (xs.starts_at at time zone v_tz)::date = (s.starts_at at time zone v_tz)::date) then
      -- Already came to a class today: Wellhub pays for one visit a day, so no free spot.
      v_reason := 'one_class_a_day';
    elsif s.booked_count >= s.capacity then
      v_reason := 'class_full';
    else
      select * into m from public.wellhub_slots where environment = p_env and session_id = s.id;
      insert into public.wellhub_bookings (environment, booking_number, session_id, wellhub_slot_id, wellhub_class_id, wellhub_user_id,
        full_name, email, status, holds_spot, answer, answered_at, checked_in_at, walk_in)
      values (p_env, 'WALKIN-' || p_event_id, s.id, m.wellhub_slot_id, m.wellhub_class_id, p_user_id,
        nullif(left(p_name, 120), ''), nullif(left(p_email, 200), ''), 'attended', true, 'RESERVED', now(), p_at, true)
      returning * into b;
      update public.class_sessions set booked_count = booked_count + 1 where id = s.id;
      v_walk_in := true;
    end if;
  end if;

  insert into public.wellhub_checkins (environment, event_id, wellhub_user_id, full_name, email, product_id, checked_in_at,
    booking_id, session_id, unmatched_reason)
  values (p_env, p_event_id, p_user_id, nullif(left(p_name, 120), ''), nullif(left(p_email, 200), ''), p_product_id, p_at,
    b.id, b.session_id, v_reason)
  returning * into c;

  if b.id is not null and b.status = 'reserved' then
    update public.wellhub_bookings set status = 'attended', checked_in_at = p_at where id = b.id;
  end if;

  return jsonb_build_object('checkin_id', c.id, 'booking_id', b.id, 'session_id', b.session_id,
    'matched', b.id is not null, 'validated', false, 'reason', v_reason, 'walk_in', v_walk_in, 'repeat', false);
end;
$$;

-- Thamires: tells Wellhub members about the one-class-a-day rule. Otherwise as in 20270112000004.
create or replace function public.assistant_knowledge()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  select jsonb_build_object(
    'today', to_char(now() at time zone 'Europe/Dublin', 'FMDay DD FMMonth YYYY'),
    'studio', jsonb_build_object('name', 'Drop Studios', 'address', '13 Sackville Place, Dublin 1, D01 (city centre, near O''Connell Street)',
      'website', 'https://www.dropstudios.ie', 'email', 'dropstudioie@gmail.com'),
    'policies', (select jsonb_build_object(
        'booking_window_days', s.booking_window_days,
        'free_cancellation_minutes_before', s.cancellation_cutoff_minutes,
        'bring_a_friend', 'First-time customers buying a Drop In can bring a friend free (2 spots for the price of one).',
        'first_class', 'New members can book their first class without a profile photo; we take it at reception.',
        'payments', 'Card, Apple Pay and Google Pay, online through Square.',
        'studio_rental', 'The Drop room can be rented by the hour at https://www.dropstudios.ie/rent : 100 m² room with laminated wooden floor, floor-to-ceiling mirrors, RGB LED lights, wall fan and industrial air fans, black light; outside the room a bathroom with shower, a fully fitted kitchen and a spacious reception. Prices: Mon–Fri €25/h, but €45/h from 18:00 to 22:00; Saturday €45/h except €25/h from 17:00 to 20:00; Sunday €45/h. Parties €45/h any time plus a €30 cleaning fee. Minimum 1 hour, 30-minute steps. Regular hours 07:00–24:00. Book and pay in the app (first-time renters are confirmed by the studio first). Weekly bookings at the same time can be booked month by month. Reschedule up to 24h before; full refund if cancelled at least 7 days before. Never during Drop classes. For anything unusual (outside 07:00–24:00, more than 12 weeks ahead, special setups) the studio confirms.',
        'gift_cards', 'Digital gift cards for any Drop pack (monthly plans are gifted as one month). Buy at https://www.dropstudios.ie/gift: add a personal message and choose the day it is emailed, or print it and give it in person. Redeem in the app at https://www.dropstudios.ie/gift/redeem or at reception. Valid for 5 years.',
        'app', 'The Drop app works in any phone browser and can be added to the home screen (no app store): https://www.dropstudios.ie/app')
      from public.app_settings s limit 1),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'label', p.display_label, 'price_eur', p.price_cents / 100.0,
        'classes', p.class_count, 'first_time_only', p.first_time_only, 'link', 'https://www.dropstudios.ie/checkout/' || p.code) order by p.sort_order), '[]')
      from public.membership_plans p where p.is_active and p.visibility = 'public'),
    'styles', (select coalesce(jsonb_agg(jsonb_build_object('name', d.name, 'level', d.level, 'description', d.description,
        'what_to_wear', d.what_to_wear, 'what_to_bring', d.what_to_bring, 'first_class', d.first_class,
        'drop_in_eur', d.drop_in_price_cents / 100.0, 'page', 'https://www.dropstudios.ie/classes/' || d.slug) order by d.sort_order), '[]')
      from public.dance_styles d where d.is_active),
    'next_14_days', (select coalesce(jsonb_agg(jsonb_build_object(
        'when', to_char(s.starts_at at time zone 'Europe/Dublin', 'Dy DD Mon HH24:MI'),
        'class', s.title, 'style', d.name, 'instructor', i.full_name,
        'availability', public._availability(s.capacity, s.booked_count),
        'special', (select e.title from public.studio_events e where e.session_id = s.id and e.status = 'published' limit 1),
        'book', 'https://www.dropstudios.ie/timetable?class=' || s.id) order by s.starts_at), '[]')
      from public.class_sessions s left join public.dance_styles d on d.id = s.style_id left join public.instructors i on i.id = s.instructor_id
      where s.status = 'scheduled' and s.starts_at > now() and s.starts_at < now() + interval '14 days'),
    -- Wellhub: described only once Drop's classes are listed on live Wellhub, so Thamires never offers it early.
    'wellhub', case when exists (select 1 from public.wellhub_slots w join public.class_sessions c on c.id = w.session_id
        where w.environment = 'production' and c.starts_at > now())
      then (select 'Drop is on Wellhub (formerly Gympass). People who have Wellhub through work can book Drop classes in the Wellhub app '
        || '(search "Drop Studios"), up to ' || s.booking_window_days || ' days ahead, with the same classes, times and teachers as our timetable. '
        || 'They check in on the Wellhub app when they arrive, from an hour before the class until it ends; the visit only counts once they have checked in on the app. '
        || 'Without a booking they can just turn up and check in on the app if the class has space. '
        || 'Wellhub members can take one Drop class a day: a second booking for the same day is turned down. '
        || 'To cancel, use the Wellhub app at least ' || s.cancellation_cutoff_minutes || ' minutes before the class; later cancellations and no-shows follow Wellhub''s own rules. '
        || 'Whether Drop is included in their plan, and any plan or billing questions, are for Wellhub. They do not need a Drop membership. '
        || 'More: https://www.dropstudios.ie/wellhub'
        from public.app_settings s limit 1)
      else 'Drop does not take Wellhub (Gympass) yet. Do not suggest booking through Wellhub.' end,
    'notes', (select notes from public.assistant_settings),
    'owner_guidance', (select coalesce(jsonb_agg(jsonb_build_object('question', g.question, 'answer', g.answer) order by g.answered_at desc), '[]')
      from (select question, answer, answered_at from public.assistant_guidance where status = 'answered' order by answered_at desc limit 60) g));
$fn$;
