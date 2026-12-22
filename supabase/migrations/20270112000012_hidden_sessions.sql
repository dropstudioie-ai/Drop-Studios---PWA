-- Hidden sessions: classes that are set up but not announced yet. Only staff see them until the owner releases them
-- (update class_sessions set is_hidden = false). Members and visitors can't see, buy or ask Thamires about them.

alter table public.class_sessions add column if not exists is_hidden boolean not null default false;

drop policy if exists sessions_read on public.class_sessions;
create policy sessions_read on public.class_sessions for select to anon, authenticated
  using (not is_hidden or public.is_staff());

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
  where ((p_session_id is not null and s.id = p_session_id)
     or (p_session_id is null and s.starts_at >= p_from and s.starts_at < p_to
         and p_to - p_from <= interval '62 days'))
    and (not s.is_hidden or public.is_staff());
$function$;

CREATE OR REPLACE FUNCTION public.create_ticket_checkout(p_session_id uuid, p_idempotency_key text, p_provider payment_provider DEFAULT 'square'::payment_provider, p_guest_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  cfg public.app_settings := public._settings();
  s public.class_sessions;
  pay public.payments;
  v_booking_id uuid;
  v_kind public.payment_kind;
  v_price int;
  v_label text;
  v_guest text;
begin
  if v_uid is null then perform public._fail('not_authenticated'); end if;
  if not public.has_profile_photo(v_uid) then perform public._fail('profile_photo_required'); end if;
  if p_provider not in ('square', 'stripe', 'dev_test') then perform public._fail('invalid_provider'); end if;
  if coalesce(length(p_idempotency_key), 0) < 8 then perform public._fail('invalid_idempotency_key'); end if;

  select * into s from public.class_sessions where id = p_session_id for update;
  if not found or (s.is_hidden and not public.is_staff()) then perform public._fail('session_not_found'); end if;

  perform public.release_expired_holds(s.id);
  select * into pay from public.payments where user_id = v_uid and idempotency_key = p_idempotency_key;
  if not found then
    -- Returning to a checkout already in progress: resume it instead of failing.
    select p.* into pay from public.payments p
    join public.bookings b on b.id = p.booking_id
    where p.user_id = v_uid and p.session_id = s.id and p.status = 'pending' and b.status = 'pending_payment';
  end if;
  if not found then
    select * into s from public.class_sessions where id = p_session_id;

    if s.is_special then
      v_kind := 'ticket';
      v_price := case when s.member_ticket_price_cents is not null and public._is_member(v_uid)
                      then s.member_ticket_price_cents else s.ticket_price_cents end;
      v_label := 'Ticket: ';
      if v_price is null then perform public._fail('tickets_not_available'); end if;
    else
      v_kind := 'drop_in';
      select drop_in_price_cents into v_price from public.dance_styles where id = s.style_id;
      v_label := 'Drop In: ';
      if v_price is null then perform public._fail('drop_in_not_available'); end if;
      if s.starts_at > now() + make_interval(days => cfg.booking_window_days) then
        perform public._fail('outside_booking_window');
      end if;
    end if;
    if s.status = 'cancelled' then perform public._fail('session_cancelled'); end if;
    if s.starts_at <= now() then perform public._fail('session_started'); end if;
    if exists (
      select 1 from public.bookings where user_id = v_uid and session_id = s.id
        and status in ('booked', 'attended', 'no_show', 'pending_payment')
    ) then perform public._fail('already_booked'); end if;
    if s.booked_count >= s.capacity then perform public._fail('session_full'); end if;
    v_guest := nullif(btrim(coalesce(p_guest_name, '')), '');
    if v_guest is not null then
      if v_kind <> 'drop_in' or not public.friend_offer_ok(v_uid) then perform public._fail('friend_offer_not_eligible'); end if;
      if s.booked_count + 2 > s.capacity then perform public._fail('no_space_for_friend'); end if;
    end if;

    insert into public.bookings (user_id, session_id, status, hold_expires_at)
    values (v_uid, s.id, 'pending_payment', now() + interval '5 minutes')
    returning id into v_booking_id;
    update public.class_sessions set booked_count = booked_count + 1 + (v_guest is not null)::int where id = s.id;
    if v_guest is not null then
      insert into public.session_guests (session_id, host_booking_id, host_user_id, guest_name)
      values (s.id, v_booking_id, v_uid, v_guest);
    end if;

    insert into public.payments (
      user_id, kind, session_id, booking_id, plan_snapshot, amount_cents, currency,
      provider, is_test, idempotency_key, created_by
    ) values (
      v_uid, v_kind, s.id, v_booking_id,
      jsonb_build_object('kind', v_kind, 'plan_name', v_label || s.title || case when v_guest is not null then ' + friend free' else '' end, 'title', s.title, 'guest_name', v_guest,
                         'starts_at', s.starts_at, 'price_cents', v_price, 'currency', 'EUR'),
      v_price, 'EUR', p_provider, p_provider = 'dev_test', p_idempotency_key, v_uid
    ) returning * into pay;
    update public.bookings set payment_id = pay.id where id = v_booking_id;
  elsif pay.session_id is distinct from p_session_id then
    perform public._fail('idempotency_conflict');
  end if;

  return jsonb_build_object(
    'payment_id', pay.id,
    'kind', pay.kind,
    'status', pay.status,
    'amount_cents', pay.amount_cents,
    'currency', pay.currency,
    'plan_name', pay.plan_snapshot ->> 'plan_name',
    'class_count', null,
    'provider', pay.provider,
    'provider_session_id', pay.provider_session_id,
    'is_test', pay.is_test
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.assistant_knowledge()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      where s.status = 'scheduled' and not s.is_hidden and s.starts_at > now() and s.starts_at < now() + interval '14 days'),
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
$function$;
