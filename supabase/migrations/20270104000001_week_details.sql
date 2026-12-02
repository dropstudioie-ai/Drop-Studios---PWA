-- Staff home "This week": the detail behind each number (same rules as admin_dashboard).
create or replace function public.admin_week_details()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_tz text := coalesce((select timezone from public.app_settings limit 1), 'Europe/Dublin');
  v_today date := (now() at time zone v_tz)::date;
  v_week_start timestamptz := ((v_today - (extract(isodow from v_today)::int - 1))::timestamp at time zone v_tz);
  v_fin boolean;
begin
  perform public._require_admin();
  v_fin := public.can_view_finance();
  return jsonb_build_object(
    'week_start', v_week_start,
    'payments', case when v_fin then (select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'name', pr.full_name, 'kind', p.kind, 'what', p.plan_snapshot ->> 'plan_name',
        'amount_cents', p.amount_cents, 'at', p.completed_at, 'provider', p.provider) order by p.completed_at desc), '[]')
      from public.payments p left join public.profiles pr on pr.id = p.user_id
      where p.status = 'succeeded' and not p.is_test and p.provider <> 'dev_test' and p.amount_cents > 0 and p.completed_at >= v_week_start) end,
    'new_members', (select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', pr.id, 'name', pr.full_name, 'joined', pr.created_at,
        'moved', exists (select 1 from public.old_app_members o where o.moved_user_id = pr.id),
        'bought', (select string_agg(distinct coalesce(p.plan_snapshot ->> 'plan_name', p.kind::text), ', ') from public.payments p
                   where p.user_id = pr.id and p.status = 'succeeded' and p.amount_cents > 0),
        'bookings', (select count(*) from public.bookings b where b.user_id = pr.id and b.status in ('booked', 'attended', 'no_show'))) order by pr.created_at desc), '[]')
      from public.profiles pr where pr.role = 'customer' and pr.created_at >= v_week_start),
    'monthly', (select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', s.user_id, 'name', pr.full_name, 'plan', s.plan_snapshot ->> 'plan_name', 'price_cents', (s.plan_snapshot ->> 'price_cents')::int,
        'status', s.status, 'next_billing_on', s.next_billing_on, 'periods_paid', s.periods_paid, 'total_periods', s.total_periods) order by pr.full_name), '[]')
      from public.member_subscriptions s join public.profiles pr on pr.id = s.user_id
      where s.status in ('active', 'past_due', 'cancel_scheduled')),
    'today', (select coalesce(jsonb_agg(x order by x ->> 'starts_at'), '[]') from (
      select jsonb_build_object('session_id', cs.id, 'title', cs.title, 'starts_at', cs.starts_at,
        'instructor', (select full_name from public.instructors i where i.id = cs.instructor_id), 'capacity', cs.capacity, 'spots_taken', cs.booked_count,
        'people', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.full_name, 'status', b.status,
              'friends', (select coalesce(jsonb_agg(g.guest_name order by g.created_at), '[]') from public.session_guests g where g.host_booking_id = b.id)) order by pr.full_name), '[]')
           from public.bookings b join public.profiles pr on pr.id = b.user_id
           where b.session_id = cs.id and b.status in ('booked', 'attended', 'no_show'))) x
      from public.class_sessions cs
      where cs.status = 'scheduled' and (cs.starts_at at time zone v_tz)::date = v_today) q)
  );
end;
$$;
revoke all on function public.admin_week_details() from public, anon;
grant execute on function public.admin_week_details() to authenticated;
