-- Admin overview: tap a figure to see the list behind it. Each kind mirrors how
-- _admin_analytics / _admin_ticket_sales / admin_recap_stats count that figure.
-- Returns { head: [...], rows: [{ user_id, cells: [...] }] }, already formatted for display.
create or replace function public.admin_overview_details(p_kind text, p_from date, p_to date, p_plan_code text default null)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_tz text := (public._settings()).timezone;
  v_start timestamptz := (p_from::timestamp at time zone v_tz);
  v_end timestamptz := ((p_to + 1)::timestamp at time zone v_tz);
  head jsonb; rows jsonb;
begin
  if p_kind like 'recap_%' then perform public._require_admin(); else perform public._require_finance(); end if;
  if p_to < p_from then perform public._fail('invalid_date_range'); end if;

  if p_kind in ('revenue', 'drop_ins', 'tickets', 'plan') then
    head := '["Paid", "Member", "For", "Amount"]';
    select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'cells', jsonb_build_array(x.paid, x.member, x.what, x.amount)) order by x.at desc), '[]') into rows
    from (
      select p.user_id, p.completed_at at, to_char(p.completed_at at time zone v_tz, 'Dy DD Mon, HH24:MI') paid,
        coalesce(pr.full_name, '—') member,
        case p.kind when 'membership' then coalesce(pu.plan_name, p.plan_snapshot ->> 'plan_name', 'Membership')
          when 'drop_in' then 'Drop In' || coalesce(': ' || s.title || ' ' || to_char(s.starts_at at time zone v_tz, 'DD Mon'), '')
          when 'ticket' then 'Ticket' || coalesce(': ' || s.title, '')
          else initcap(p.kind::text) end what,
        '€' || to_char(p.amount_cents / 100.0, 'FM999990.00') amount
      from public.payments p
      left join public.profiles pr on pr.id = p.user_id
      left join public.membership_purchases pu on pu.payment_id = p.id
      left join public.bookings b on b.id = p.booking_id
      left join public.class_sessions s on s.id = b.session_id
      where p.status = 'succeeded' and not p.is_test and p.completed_at >= v_start and p.completed_at < v_end
        and (p_kind = 'revenue'
          or (p_kind = 'drop_ins' and p.kind::text = 'drop_in')
          or (p_kind = 'tickets' and p.kind::text = 'ticket')
          or (p_kind = 'plan' and pu.plan_code = p_plan_code))
    ) x;

  elsif p_kind in ('occupancy', 'attended') then
    head := case p_kind when 'occupancy' then '["Class", "When", "Booked", "Full"]' else '["Class", "When", "Attended", "Not marked yet"]' end;
    select coalesce(jsonb_agg(jsonb_build_object('user_id', null, 'cells',
      case p_kind when 'occupancy' then jsonb_build_array(x.title, x.at_txt, x.booked || ' / ' || x.capacity, coalesce(round(100.0 * x.booked / nullif(x.capacity, 0)) || '%', '—'))
        else jsonb_build_array(x.title, x.at_txt, x.attended, x.unmarked) end) order by x.starts_at desc), '[]') into rows
    from (
      select s.title, s.starts_at, to_char(s.starts_at at time zone v_tz, 'Dy DD Mon, HH24:MI') at_txt, s.capacity, s.booked_count booked,
        (select count(*) from public.bookings b left join public.memberships m on m.id = b.membership_id
          where b.session_id = s.id and b.status = 'attended' and not coalesce(m.is_test, false)) attended,
        (select count(*) from public.bookings b left join public.memberships m on m.id = b.membership_id
          where b.session_id = s.id and b.status = 'booked' and not coalesce(m.is_test, false)) unmarked
      from public.class_sessions s
      where s.starts_at >= v_start and s.starts_at < v_end and s.starts_at < now()
    ) x
    where p_kind = 'occupancy' or x.attended + x.unmarked > 0;

  elsif p_kind = 'intro' then
    head := '["Member", "Intro bought", "Bought again", "Next plan"]';
    select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'cells', jsonb_build_array(x.member, x.bought, case when x.next_plan is null then 'No' else 'Yes ✓' end, coalesce(x.next_plan, '—'))) order by x.purchased_at desc), '[]') into rows
    from (
      select i.user_id, i.purchased_at, coalesce(pr.full_name, '—') member, to_char(i.purchased_at at time zone v_tz, 'DD Mon YYYY') bought,
        (select l.plan_name || ' (' || to_char(l.purchased_at at time zone v_tz, 'DD Mon') || ')' from public.membership_purchases l
          where l.user_id = i.user_id and not l.is_test and not l.first_time_only and l.purchased_at > i.purchased_at order by l.purchased_at limit 1) next_plan
      from public.membership_purchases i left join public.profiles pr on pr.id = i.user_id
      where i.first_time_only and not i.is_test and i.purchased_at >= v_start and i.purchased_at < v_end
    ) x;

  elsif p_kind in ('usage', 'repeat', 'unused') then
    head := '["Member", "Plan", "Classes used", "Ended", "Bought again"]';
    select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'cells', jsonb_build_array(x.member, x.plan_name, x.used, x.ended, case when x.repurchased then 'Yes ✓' else 'No' end)) order by x.end_at desc), '[]') into rows
    from (
      select m.user_id, coalesce(pr.full_name, '—') member, m.plan_name,
        (m.classes_total - m.classes_remaining) || ' of ' || m.classes_total used,
        case when m.classes_remaining = 0 then 'All used' else 'Expired ' || to_char(m.expires_at at time zone v_tz, 'DD Mon') end ended,
        least(m.expires_at, now()) end_at,
        exists (select 1 from public.membership_purchases nxt where nxt.user_id = m.user_id and not nxt.is_test and nxt.purchased_at > m.created_at) repurchased,
        m.classes_remaining
      from public.memberships m
      join public.membership_purchases pu on pu.id = m.purchase_id
      left join public.profiles pr on pr.id = m.user_id
      where not m.is_test and m.admin_status = 'valid'
        and pu.purchased_at >= v_start and pu.purchased_at < v_end
        and (m.classes_remaining = 0 or m.expires_at <= now())
    ) x
    where p_kind <> 'unused' or x.classes_remaining > 0;

  elsif p_kind = 'cancellations' then
    head := '["Member", "Class", "When", "What happened"]';
    select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'cells', jsonb_build_array(x.member, x.title, x.at_txt, x.what)) order by x.starts_at desc), '[]') into rows
    from (
      select b.user_id, coalesce(pr.full_name, '—') member, s.title, s.starts_at, to_char(s.starts_at at time zone v_tz, 'Dy DD Mon, HH24:MI') at_txt,
        case b.status when 'cancelled' then 'Cancelled in time' when 'late_cancelled' then 'Late cancel' else 'No-show' end what
      from public.bookings b join public.class_sessions s on s.id = b.session_id left join public.profiles pr on pr.id = b.user_id
      where b.status in ('cancelled', 'late_cancelled', 'no_show') and s.starts_at >= v_start and s.starts_at < v_end
      union all
      select null, 'Studio', s.title, s.starts_at, to_char(s.starts_at at time zone v_tz, 'Dy DD Mon, HH24:MI'), 'Class cancelled by studio'
      from public.class_sessions s where s.status = 'cancelled' and s.starts_at >= v_start and s.starts_at < v_end and s.starts_at < now()
    ) x;

  elsif p_kind in ('recap_opened', 'recap_end', 'recap_video', 'recap_shared') then
    head := '["Member", "First opened", "Last opened", "Opens", "Watched to the end", "Video", "Shared"]';
    select coalesce(jsonb_agg(jsonb_build_object('user_id', v.user_id, 'cells', jsonb_build_array(
      coalesce(pr.full_name, '—'),
      to_char(v.first_opened_at at time zone v_tz, 'Dy DD Mon, HH24:MI'),
      to_char(v.last_opened_at at time zone v_tz, 'Dy DD Mon, HH24:MI'),
      v.opens,
      coalesce(to_char(v.reached_end_at at time zone v_tz, 'DD Mon, HH24:MI'), '—'),
      coalesce(to_char(v.video_made_at at time zone v_tz, 'DD Mon, HH24:MI'), '—'),
      coalesce(to_char(v.shared_at at time zone v_tz, 'DD Mon, HH24:MI'), '—'))) order by v.first_opened_at desc), '[]') into rows
    from public.recap_views v left join public.profiles pr on pr.id = v.user_id
    where v.year = 2026
      and case p_kind when 'recap_end' then v.reached_end_at is not null when 'recap_video' then v.video_made_at is not null
        when 'recap_shared' then v.shared_at is not null else true end;
  else
    perform public._fail('unknown_detail');
  end if;
  return jsonb_build_object('head', head, 'rows', rows);
end;
$$;
revoke all on function public.admin_overview_details(text, date, date, text) from public, anon;
grant execute on function public.admin_overview_details(text, date, date, text) to authenticated;
