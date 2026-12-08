-- Teens (12–17) linked to a parent's account.
-- Each teen is a member profile with no login of their own (no email, no password, sign-in blocked),
-- so bookings, passes, class lists and check-in work exactly as for any member. The parent manages
-- everything through the functions below. Teens are never photographed and get no emails or marketing.

create table if not exists public.teen_details (
  teen_id uuid primary key references public.profiles(id) on delete cascade,
  guardian_id uuid not null references public.profiles(id) on delete cascade,
  medical_notes text,
  emergency_name text,
  emergency_phone text,
  collected_by text,
  consent_at timestamptz not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists teen_details_guardian on public.teen_details (guardian_id) where archived_at is null;

alter table public.teen_details enable row level security;
revoke all on public.teen_details from anon;
drop policy if exists teen_details_read on public.teen_details;
create policy teen_details_read on public.teen_details for select to authenticated
  using (guardian_id = auth.uid() or public.is_admin());

-- True for a profile that is a teen managed by a parent (now or in the past).
create or replace function public.is_managed_teen(p_user uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.teen_details where teen_id = p_user);
$$;

-- The caller's own active teen, or an error.
create or replace function public._my_teen(p_teen_id uuid)
returns public.teen_details language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.teen_details;
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  select * into t from public.teen_details where teen_id = p_teen_id and guardian_id = auth.uid() and archived_at is null;
  if not found then perform public._fail('teen_not_found'); end if;
  return t;
end;
$$;

create or replace function public._check_teen_input(p_full_name text, p_date_of_birth date, p_medical_notes text,
  p_emergency_name text, p_emergency_phone text, p_collected_by text)
returns void language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if length(btrim(coalesce(p_full_name, ''))) < 2 or length(p_full_name) > 80 then perform public._fail('teen_name_required'); end if;
  if p_date_of_birth is null then perform public._fail('teen_age'); end if;
  if length(coalesce(p_medical_notes, '')) > 1000 or length(coalesce(p_emergency_name, '')) > 80
     or length(coalesce(p_emergency_phone, '')) > 30 or length(coalesce(p_collected_by, '')) > 200 then
    perform public._fail('teen_details_too_long');
  end if;
end;
$$;

create or replace function public._teen_age(p_dob date)
returns int language sql stable set search_path = public, pg_temp as $$
  select date_part('year', age(public._local_today(), p_dob))::int;
$$;

create or replace function public.add_teen(p_full_name text, p_date_of_birth date, p_medical_notes text, p_emergency_name text,
  p_emergency_phone text, p_collected_by text, p_consent boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me public.profiles;
  v_id uuid := gen_random_uuid();
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  select * into v_me from public.profiles where id = auth.uid();
  if public.is_managed_teen(v_me.id) then perform public._fail('forbidden'); end if;
  if v_me.date_of_birth is not null and public._teen_age(v_me.date_of_birth) < 18 then perform public._fail('guardian_must_be_adult'); end if;
  if not coalesce(p_consent, false) then perform public._fail('teen_consent_required'); end if;
  perform public._check_teen_input(p_full_name, p_date_of_birth, p_medical_notes, p_emergency_name, p_emergency_phone, p_collected_by);
  if public._teen_age(p_date_of_birth) not between 12 and 17 then perform public._fail('teen_age'); end if;
  if (select count(*) from public.teen_details where guardian_id = v_me.id and archived_at is null) >= 6 then
    perform public._fail('too_many_teens');
  end if;

  -- A sign-in-less account: no email or password, and blocked from signing in.
  insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, banned_until, is_sso_user, is_anonymous)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', null,
    jsonb_build_object('provider', 'drop_teen', 'providers', '[]'::jsonb, 'guardian_id', v_me.id),
    jsonb_build_object('full_name', btrim(p_full_name), 'date_of_birth', p_date_of_birth, 'notifications', false, 'marketing', false),
    now(), now(), now() + interval '100 years', false, false);

  -- handle_new_user() has created the profile; make sure nothing can reach the teen directly.
  update public.profiles set full_name = btrim(p_full_name), date_of_birth = p_date_of_birth, email = null, phone = null,
    notify_email = false, notify_push = false, marketing_opt_in = false, marketing_consent_at = null
  where id = v_id;

  insert into public.teen_details (teen_id, guardian_id, medical_notes, emergency_name, emergency_phone, collected_by, consent_at)
  values (v_id, v_me.id, nullif(btrim(p_medical_notes), ''), nullif(btrim(p_emergency_name), ''),
    nullif(btrim(p_emergency_phone), ''), nullif(btrim(p_collected_by), ''), now());

  perform public._audit('teen_added', 'profile', v_id::text, jsonb_build_object('guardian_id', v_me.id));
  return jsonb_build_object('teen_id', v_id);
end;
$$;

create or replace function public.update_teen(p_teen_id uuid, p_full_name text, p_date_of_birth date, p_medical_notes text,
  p_emergency_name text, p_emergency_phone text, p_collected_by text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.teen_details := public._my_teen(p_teen_id);
begin
  perform public._check_teen_input(p_full_name, p_date_of_birth, p_medical_notes, p_emergency_name, p_emergency_phone, p_collected_by);
  if public._teen_age(p_date_of_birth) not between 12 and 17 then perform public._fail('teen_age'); end if;
  update public.profiles set full_name = btrim(p_full_name), date_of_birth = p_date_of_birth, updated_at = now() where id = t.teen_id;
  update public.teen_details set medical_notes = nullif(btrim(p_medical_notes), ''), emergency_name = nullif(btrim(p_emergency_name), ''),
    emergency_phone = nullif(btrim(p_emergency_phone), ''), collected_by = nullif(btrim(p_collected_by), ''), updated_at = now()
  where teen_id = t.teen_id;
  perform public._audit('teen_updated', 'profile', t.teen_id::text, jsonb_build_object('guardian_id', t.guardian_id));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.remove_teen(p_teen_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.teen_details := public._my_teen(p_teen_id);
begin
  if exists (select 1 from public.bookings b join public.class_sessions s on s.id = b.session_id
             where b.user_id = t.teen_id and b.status in ('booked', 'pending_payment') and s.starts_at > now()) then
    perform public._fail('teen_has_bookings');
  end if;
  if exists (select 1 from public.memberships m where m.user_id = t.teen_id and m.classes_remaining > 0
             and m.admin_status <> 'cancelled' and (m.expires_at is null or m.expires_at > now())) then
    perform public._fail('teen_has_passes');
  end if;
  update public.teen_details set archived_at = now(), updated_at = now() where teen_id = t.teen_id;
  perform public._audit('teen_removed', 'profile', t.teen_id::text, jsonb_build_object('guardian_id', t.guardian_id));
  return jsonb_build_object('ok', true);
end;
$$;

-- The parent's teens with their upcoming classes and passes.
create or replace function public.my_teens()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'teen_id', p.id, 'full_name', p.full_name, 'date_of_birth', p.date_of_birth, 'age', public._teen_age(p.date_of_birth),
      'medical_notes', t.medical_notes, 'emergency_name', t.emergency_name, 'emergency_phone', t.emergency_phone,
      'collected_by', t.collected_by, 'consent_at', t.consent_at,
      'upcoming', (select coalesce(jsonb_agg(jsonb_build_object(
          'booking_id', b.id, 'session_id', s.id, 'title', s.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
          'instructor', i.full_name, 'pass_owner', case when m.user_id = p.id then 'teen' when m.id is null then null else 'parent' end,
          'is_ticket', b.payment_id is not null
        ) order by s.starts_at), '[]'::jsonb)
        from public.bookings b join public.class_sessions s on s.id = b.session_id
        left join public.instructors i on i.id = s.instructor_id
        left join public.memberships m on m.id = b.membership_id
        where b.user_id = p.id and b.status = 'booked' and s.ends_at > now()),
      'passes', (select coalesce(jsonb_agg(jsonb_build_object(
          'membership_id', m.id, 'plan_name', m.plan_name, 'classes_remaining', m.classes_remaining, 'expires_at', m.expires_at
        ) order by m.expires_at nulls last), '[]'::jsonb)
        from public.memberships m
        where m.user_id = p.id and m.classes_remaining > 0 and m.admin_status <> 'cancelled' and (m.expires_at is null or m.expires_at > now()))
    ) order by p.date_of_birth), '[]'::jsonb)
    from public.teen_details t join public.profiles p on p.id = t.teen_id
    where t.guardian_id = auth.uid() and t.archived_at is null
  );
end;
$$;

-- For one class: each of the parent's teens, whether they're booked, and the passes that can pay for it
-- (the teen's own first, then the parent's).
create or replace function public.teen_booking_options(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.class_sessions;
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  select * into s from public.class_sessions where id = p_session_id;
  if not found then perform public._fail('session_not_found'); end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'teen_id', p.id, 'full_name', p.full_name, 'age', public._teen_age(p.date_of_birth),
      'booking_id', (select b.id from public.bookings b where b.user_id = p.id and b.session_id = s.id and b.status in ('booked', 'attended', 'no_show', 'pending_payment') limit 1),
      'issue', public._session_issue(s, p.id),
      'passes', (select coalesce(jsonb_agg(jsonb_build_object(
          'membership_id', m.id, 'plan_name', m.plan_name, 'classes_remaining', m.classes_remaining, 'expires_at', m.expires_at,
          'owner', case when m.user_id = p.id then 'teen' else 'parent' end
        ) order by (m.user_id <> p.id), (m.activated_at is null), m.expires_at, m.created_at), '[]'::jsonb)
        from public.memberships m
        where m.user_id in (p.id, auth.uid()) and public._membership_issue(m, s) is null)
    ) order by p.date_of_birth), '[]'::jsonb)
    from public.teen_details t join public.profiles p on p.id = t.teen_id
    where t.guardian_id = auth.uid() and t.archived_at is null
  );
end;
$$;

-- Book a teen into a class with the teen's own pass or one of the parent's.
create or replace function public.book_class_for_teen(p_session_id uuid, p_teen_id uuid, p_membership_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.teen_details := public._my_teen(p_teen_id);
  v_me uuid := auth.uid();
  s public.class_sessions;
  m public.memberships;
  cand public.memberships;
  v_issue text;
  v_live_issue text;
  v_dead_issue text;
  v_booking_id uuid;
  v_remaining int;
begin
  select * into s from public.class_sessions where id = p_session_id for update;
  if not found then perform public._fail('session_not_found'); end if;
  v_issue := public._session_issue(s, t.teen_id);
  if v_issue is not null then perform public._fail(v_issue); end if;

  if p_membership_id is not null then
    select * into m from public.memberships where id = p_membership_id and user_id in (t.teen_id, v_me) for update;
    if not found then perform public._fail('membership_not_found'); end if;
    v_issue := public._membership_issue(m, s);
    if v_issue is not null then perform public._fail(v_issue); end if;
  else
    for cand in
      select * from public.memberships where user_id in (t.teen_id, v_me)
      order by (user_id <> t.teen_id), (activated_at is null), expires_at, created_at
      for update
    loop
      v_issue := public._membership_issue(cand, s);
      if v_issue is null then m := cand; exit;
      elsif v_issue in ('membership_expired', 'no_classes_left', 'membership_cancelled') then v_dead_issue := coalesce(v_dead_issue, v_issue);
      else v_live_issue := coalesce(v_live_issue, v_issue);
      end if;
    end loop;
    if m.id is null then perform public._fail(coalesce(v_live_issue, v_dead_issue, 'no_membership')); end if;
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
    insert into public.bookings (user_id, session_id, membership_id) values (t.teen_id, s.id, m.id)
    returning id into v_booking_id;
  exception when unique_violation then
    perform public._fail('already_booked');
  end;

  update public.memberships set classes_remaining = classes_remaining - 1 where id = m.id
  returning classes_remaining into v_remaining;
  -- The ledger line belongs to the pass's owner, so a parent sees their own pass history.
  insert into public.credit_transactions (membership_id, user_id, delta, balance_after, kind, booking_id, actor_id)
  values (m.id, m.user_id, -1, v_remaining, 'booking', v_booking_id, v_me);
  update public.class_sessions set booked_count = booked_count + 1 where id = s.id;

  return jsonb_build_object('booking_id', v_booking_id, 'membership_id', m.id, 'classes_remaining', v_remaining,
    'pass_owner', case when m.user_id = t.teen_id then 'teen' else 'parent' end);
end;
$$;

create or replace function public.cancel_teen_booking(p_booking_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.bookings;
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  select b2.* into b from public.bookings b2
  join public.teen_details t on t.teen_id = b2.user_id and t.guardian_id = auth.uid() and t.archived_at is null
  where b2.id = p_booking_id;
  if not found then perform public._fail('booking_not_found'); end if;
  if b.payment_id is not null and b.status = 'booked' then perform public._fail('ticket_contact_studio'); end if;
  return public._cancel_booking(p_booking_id, false, null, false);
end;
$$;

-- Move one of the parent's unused passes to a teen, so it's only used for that teen.
create or replace function public.give_pass_to_teen(p_membership_id uuid, p_teen_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.teen_details := public._my_teen(p_teen_id);
  m public.memberships;
begin
  select * into m from public.memberships where id = p_membership_id and user_id = auth.uid() for update;
  if not found then perform public._fail('membership_not_found'); end if;
  if m.subscription_id is not null then perform public._fail('pass_is_subscription'); end if;
  if m.friend_pass or m.is_test or m.admin_status = 'cancelled' or m.classes_remaining <= 0
     or (m.expires_at is not null and m.expires_at <= now()) then
    perform public._fail('pass_not_transferable');
  end if;
  if exists (select 1 from public.bookings where membership_id = m.id) then perform public._fail('pass_already_used'); end if;
  update public.memberships set user_id = t.teen_id, updated_at = now() where id = m.id;
  perform public._audit('pass_given_to_teen', 'membership', m.id::text, jsonb_build_object('teen_id', t.teen_id, 'guardian_id', t.guardian_id));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.is_managed_teen(uuid), public._my_teen(uuid), public._check_teen_input(text, date, text, text, text, text),
  public._teen_age(date), public.add_teen(text, date, text, text, text, text, boolean), public.update_teen(uuid, text, date, text, text, text, text),
  public.remove_teen(uuid), public.my_teens(), public.teen_booking_options(uuid), public.book_class_for_teen(uuid, uuid, uuid),
  public.cancel_teen_booking(uuid), public.give_pass_to_teen(uuid, uuid) from public, anon;
grant execute on function public.is_managed_teen(uuid), public.add_teen(text, date, text, text, text, text, boolean),
  public.update_teen(uuid, text, date, text, text, text, text), public.remove_teen(uuid), public.my_teens(),
  public.teen_booking_options(uuid), public.book_class_for_teen(uuid, uuid, uuid), public.cancel_teen_booking(uuid),
  public.give_pass_to_teen(uuid, uuid) to authenticated;

-- Class list for teachers: add the teen details (live definition, plus the teen fields).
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
                          then date_part('year', age(v_day, p.date_of_birth))::int end,
          -- Teens booked by a parent: shown with an Under 18 badge, their notes and who to call.
          'teen', td.teen_id is not null,
          'age', case when td.teen_id is not null then date_part('year', age(v_day, p.date_of_birth))::int end,
          'guardian_name', g.full_name, 'guardian_phone', g.phone,
          'medical_notes', td.medical_notes, 'emergency_name', td.emergency_name, 'emergency_phone', td.emergency_phone,
          'collected_by', td.collected_by
        ) order by (b.status = 'pending_payment'), p.full_name), '[]'::jsonb)
      from public.bookings b
      join public.profiles p on p.id = b.user_id
      left join public.memberships m on m.id = b.membership_id
      left join public.payments pay on pay.id = b.payment_id
      left join public.teen_details td on td.teen_id = p.id
      left join public.profiles g on g.id = td.guardian_id
      where b.session_id = s.id and b.status in ('booked', 'attended', 'no_show', 'pending_payment')
    )
  );
end;
$function$;

-- Cancelling: the returned class is recorded for the pass's owner (live definition, one line changed).
create or replace function public._cancel_booking(p_booking_id uuid, p_by_admin boolean, p_reason text, p_force_restore boolean, p_refund_kind ledger_kind DEFAULT NULL::ledger_kind)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  cfg public.app_settings := public._settings();
  v_session_id uuid;
  s public.class_sessions;
  b public.bookings;
  v_late boolean;
  v_restore boolean;
  v_status public.booking_status;
  v_remaining int;
  v_kind public.ledger_kind;
begin
  select session_id into v_session_id from public.bookings where id = p_booking_id;
  if not found then perform public._fail('booking_not_found'); end if;

  select * into s from public.class_sessions where id = v_session_id for update;
  select * into b from public.bookings where id = p_booking_id;
  if b.membership_id is not null then
    perform 1 from public.memberships where id = b.membership_id for update;
  end if;
  select * into b from public.bookings where id = p_booking_id for update;

  if b.status not in ('booked', 'pending_payment') then perform public._fail('booking_not_active'); end if;

  -- Abandoning an unpaid ticket hold.
  if b.status = 'pending_payment' then
    update public.bookings
    set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
        cancel_reason = coalesce(p_reason, 'Checkout abandoned'), hold_expires_at = null
    where id = b.id;
    update public.class_sessions set booked_count = greatest(booked_count - 1, 0) where id = s.id;
    update public.payments set status = 'cancelled' where id = b.payment_id and status = 'pending';
    return jsonb_build_object('status', 'cancelled', 'class_restored', false, 'late', false);
  end if;

  if not p_by_admin and s.starts_at <= now() then perform public._fail('session_started'); end if;

  v_late := now() > s.starts_at - make_interval(mins => cfg.cancellation_cutoff_minutes);
  v_restore := b.membership_id is not null
    and (p_force_restore or not v_late or cfg.late_cancel_restores_class);
  v_status := case when v_late and not p_by_admin then 'late_cancelled' else 'cancelled' end;

  update public.bookings
  set status = v_status, class_restored = v_restore, cancelled_at = now(),
      cancelled_by = auth.uid(), cancel_reason = p_reason
  where id = b.id;

  update public.class_sessions set booked_count = greatest(booked_count - 1, 0) where id = s.id;

  if v_restore then
    v_kind := coalesce(p_refund_kind, case when v_late then 'late_cancel_refund' else 'cancel_refund' end::public.ledger_kind);
    update public.memberships set classes_remaining = classes_remaining + 1
    where id = b.membership_id
    returning classes_remaining into v_remaining;
    insert into public.credit_transactions (membership_id, user_id, delta, balance_after, kind, booking_id, actor_id, reason)
    -- The pass owner's history (a teen's class may use a parent's pass; same person for everyone else).
    values (b.membership_id, coalesce((select user_id from public.memberships where id = b.membership_id), b.user_id), 1, v_remaining, v_kind, b.id, auth.uid(), p_reason);
  end if;

  if b.payment_id is not null then
    -- Paid ticket or Drop In: the member chooses a class credit (valid 1 month) or a refund.
    perform public._offer_ticket_choice(b, s, p_reason);
  end if;

  if p_by_admin then
    perform public._audit('booking_cancelled', 'booking', b.id::text,
      jsonb_build_object('reason', p_reason, 'class_restored', v_restore, 'user_id', b.user_id));
  end if;

  return jsonb_build_object('status', v_status, 'class_restored', v_restore, 'late', v_late);
end;
$function$;

-- Drop never photographs under-18s: a teen's profile can't hold a photo.
create or replace function public._no_teen_photos()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.avatar_path is not null and public.is_managed_teen(new.id) then perform public._fail('teen_no_photos'); end if;
  return new;
end;
$$;
drop trigger if exists profiles_no_teen_photos on public.profiles;
create trigger profiles_no_teen_photos before insert or update of avatar_path on public.profiles
  for each row execute function public._no_teen_photos();
