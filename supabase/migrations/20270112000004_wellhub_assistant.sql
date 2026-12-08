-- Thamires (the studio's assistant) answers questions about Wellhub. The answer switches on by itself once
-- Drop's classes are listed on live Wellhub; until then she says Drop doesn't take Wellhub yet.
-- Same function as in 20261201000001_studio_rental.sql (checked identical to the live one), plus 'wellhub'.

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
        || 'To cancel, use the Wellhub app at least ' || s.cancellation_cutoff_minutes || ' minutes before the class; later cancellations and no-shows follow Wellhub''s own rules. '
        || 'Whether Drop is included in their plan, and any plan or billing questions, are for Wellhub. They do not need a Drop membership. '
        || 'More: https://www.dropstudios.ie/wellhub'
        from public.app_settings s limit 1)
      else 'Drop does not take Wellhub (Gympass) yet. Do not suggest booking through Wellhub.' end,
    'notes', (select notes from public.assistant_settings),
    'owner_guidance', (select coalesce(jsonb_agg(jsonb_build_object('question', g.question, 'answer', g.answer) order by g.answered_at desc), '[]')
      from (select question, answer, answered_at from public.assistant_guidance where status = 'answered' order by answered_at desc limit 60) g));
$fn$;
revoke all on function public.assistant_knowledge() from public, anon, authenticated;
grant execute on function public.assistant_knowledge() to service_role;
