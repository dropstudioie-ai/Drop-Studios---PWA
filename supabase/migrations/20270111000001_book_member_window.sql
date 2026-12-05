-- Booking a member who forgot: instructors can add them until 20 minutes after
-- the class ends (admins up to 14 days after). Nobody is checked in
-- automatically: the instructor or an admin marks attendance.

create or replace function public._book_for(p_user uuid, p_session_id uuid, p_membership_id uuid, p_actor uuid, p_by_staff boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := p_user;
  s public.class_sessions;
  m public.memberships;
  cand public.memberships;
  v_issue text;
  v_live_issue text;
  v_dead_issue text;
  v_booking_id uuid;
  v_remaining int;
begin
  if v_uid is null then perform public._fail('not_authenticated'); end if;

  select * into s from public.class_sessions where id = p_session_id for update;
  if not found then perform public._fail('session_not_found'); end if;

  if p_by_staff then
    -- Staff add members at the door: no booking window, open until the class ends.
    if s.status = 'cancelled' then perform public._fail('session_cancelled'); end if;
    -- Instructors can add someone who forgot until 20 minutes after the class; admins for up to 14 days.
    if s.ends_at <= now()
       and not (s.ends_at > now() - interval '20 minutes')
       and not (public.is_admin() and s.ends_at > now() - interval '14 days') then
      perform public._fail('session_started');
    end if;
    if exists (
      select 1 from public.bookings where user_id = v_uid and session_id = s.id
        and status in ('booked', 'attended', 'no_show', 'pending_payment')
    ) then perform public._fail('already_booked'); end if;
    if s.booked_count >= s.capacity then perform public._fail('session_full'); end if;
  else
    v_issue := public._session_issue(s, v_uid);
    if v_issue is not null then perform public._fail(v_issue); end if;
  end if;

  if p_membership_id is not null then
    select * into m from public.memberships
    where id = p_membership_id and user_id = v_uid for update;
    if not found then perform public._fail('membership_not_found'); end if;
    v_issue := public._membership_issue(m, s);
    if v_issue is not null then perform public._fail(v_issue); end if;
  else
    -- Use the pack that expires soonest; packs awaiting activation go last.
    for cand in
      select * from public.memberships
      where user_id = v_uid
      order by (activated_at is null), expires_at, created_at
      for update
    loop
      v_issue := public._membership_issue(cand, s);
      if v_issue is null then
        m := cand;
        exit;
      elsif v_issue in ('membership_expired', 'no_classes_left', 'membership_cancelled') then
        v_dead_issue := coalesce(v_dead_issue, v_issue);
      else
        v_live_issue := coalesce(v_live_issue, v_issue);
      end if;
    end loop;
    if m.id is null then
      perform public._fail(coalesce(v_live_issue, v_dead_issue, 'no_membership'));
    end if;
  end if;

  if m.activated_at is null then
    update public.memberships mm
    set activated_at = now(),
        base_expires_at = public.compute_expiry(now(), pu.validity_days, 0),
        expires_at = public.compute_expiry(now(), pu.validity_days, 0)
    from public.membership_purchases pu
    where mm.id = m.id and pu.id = mm.purchase_id;
  end if;

  begin
    insert into public.bookings (user_id, session_id, membership_id)
    values (v_uid, s.id, m.id)
    returning id into v_booking_id;
  exception when unique_violation then
    perform public._fail('already_booked');
  end;

  update public.memberships set classes_remaining = classes_remaining - 1
  where id = m.id
  returning classes_remaining into v_remaining;

  insert into public.credit_transactions (membership_id, user_id, delta, balance_after, kind, booking_id, actor_id)
  values (m.id, v_uid, -1, v_remaining, 'booking', v_booking_id, p_actor);

  update public.class_sessions set booked_count = booked_count + 1 where id = s.id;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'membership_id', m.id,
    'classes_remaining', v_remaining
  );
end;
$function$;

create or replace function public.staff_book_member(p_session_id uuid, p_user_id uuid, p_membership_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._require_staff_dob();
  return public._staff_book_member(p_session_id, p_user_id, p_membership_id);
end;
$$;

-- The renter behind a rental booking (for the studio calendar).
create or replace function public.admin_renter_by_booking(p_booking_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_user uuid;
begin
  perform public._require_admin();
  select user_id into v_user from public.rental_bookings where id = p_booking_id;
  if v_user is null then perform public._fail('not_found'); end if;
  return public.admin_renter(v_user);
end;
$$;
revoke all on function public.admin_renter_by_booking(uuid) from public, anon;
grant execute on function public.admin_renter_by_booking(uuid) to authenticated;
