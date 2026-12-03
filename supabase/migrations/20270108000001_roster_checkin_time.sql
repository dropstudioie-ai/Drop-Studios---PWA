-- Class list: when each member checked in, and whether they scanned the QR themselves.
create or replace function public._staff_roster(p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  s public.class_sessions;
  v_day date;
begin
  if auth.uid() is null or not public.can_staff_session(p_session_id) then perform public._fail('forbidden'); end if;
  select * into s from public.class_sessions where id = p_session_id;
  if not found then perform public._fail('session_not_found'); end if;
  v_day := public._local_date(s.starts_at);
  return jsonb_build_object(
    'session_id', s.id, 'title', s.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
    'capacity', s.capacity, 'booked_count', s.booked_count, 'status', s.status,
    'bookings', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'booking_id', b.id, 'user_id', p.id, 'full_name', p.full_name, 'avatar_path', p.avatar_path,
          'email', p.email, 'phone', p.phone,
          'guest_name', (select string_agg(g.guest_name, ', ' order by g.created_at) from public.session_guests g where g.host_booking_id = b.id),
          'guest_count', (select count(*) from public.session_guests g where g.host_booking_id = b.id),
          'guests', (select coalesce(jsonb_agg(jsonb_build_object('name', g.guest_name, 'credit', g.credit_used) order by g.created_at), '[]') from public.session_guests g where g.host_booking_id = b.id),
          'status', b.status, 'class_restored', b.class_restored, 'booked_at', b.booked_at,
          'checked_in_at', case when b.status = 'attended' then b.attendance_marked_at end, 'self_checked_in', b.status = 'attended' and b.attendance_marked_by = b.user_id,
          'kind', coalesce(pay.kind::text, 'membership'),
          'plan_name', m.plan_name,
          'is_new', public._is_new_member(p.id, s.starts_at),
          'is_birthday', public._birthday_on(p.date_of_birth, v_day),
          'turning', case when public._birthday_on(p.date_of_birth, v_day)
                          then date_part('year', age(v_day, p.date_of_birth))::int end
        ) order by (b.status = 'pending_payment'), p.full_name), '[]'::jsonb)
      from public.bookings b
      join public.profiles p on p.id = b.user_id
      left join public.memberships m on m.id = b.membership_id
      left join public.payments pay on pay.id = b.payment_id
      where b.session_id = s.id and b.status in ('booked', 'attended', 'no_show', 'pending_payment')
    )
  );
end;
$function$;
