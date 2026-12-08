-- Wellhub (formerly Gympass): our classes are listed on Wellhub, their users book a spot, and their
-- check-ins are validated. All of it runs in the wellhub-sync and wellhub-webhook edge functions with the
-- service role; nothing here is callable by members. Every row records which Wellhub environment
-- (sandbox or production) it belongs to, so testing in the sandbox never mixes with live data.
--
-- One Wellhub class per dance style; one Wellhub slot per dated class session.
-- A Wellhub booking takes a real spot (class_sessions.booked_count), exactly like a member's booking.

create table if not exists public.wellhub_classes (
  environment text not null check (environment in ('sandbox', 'production')),
  style_id uuid not null references public.dance_styles (id) on delete cascade,
  wellhub_class_id bigint not null,
  product_id bigint not null,
  -- What was last sent, so the class is only updated when the style changes.
  synced_fingerprint text not null,
  synced_at timestamptz not null default now(),
  primary key (environment, style_id),
  unique (environment, wellhub_class_id)
);

create table if not exists public.wellhub_slots (
  id bigint generated always as identity primary key,
  environment text not null check (environment in ('sandbox', 'production')),
  -- Null once the session itself is deleted: the slot is then removed from Wellhub.
  session_id uuid references public.class_sessions (id) on delete set null,
  wellhub_class_id bigint not null,
  wellhub_slot_id bigint not null,
  synced_fingerprint text not null,
  synced_booked int not null,
  synced_capacity int not null,
  synced_at timestamptz not null default now(),
  unique (environment, wellhub_slot_id)
);
create unique index if not exists wellhub_slots_session_uq on public.wellhub_slots (environment, session_id) where session_id is not null;

create table if not exists public.wellhub_bookings (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('sandbox', 'production')),
  booking_number text not null,
  session_id uuid references public.class_sessions (id) on delete set null,
  wellhub_slot_id bigint not null,
  wellhub_class_id bigint,
  wellhub_user_id text not null,          -- Wellhub's unique_token (13 digits)
  full_name text,
  email text,
  -- reserved: has a spot. attended: checked in through Wellhub. expired: Wellhub never got our answer
  -- within 15 minutes, so it rejected the booking itself and the spot went back.
  status text not null check (status in ('reserved', 'rejected', 'cancelled', 'late_cancelled', 'attended', 'cancelled_by_studio', 'expired')),
  holds_spot boolean not null default false,   -- true while counted in class_sessions.booked_count
  reject_reason text,
  -- Our answer to Wellhub (Validate Booking): must reach Wellhub within 15 minutes of the request.
  answer text not null check (answer in ('RESERVED', 'REJECTED')),
  answered_at timestamptz,
  answer_error text,
  answer_attempts int not null default 0,
  requested_at timestamptz not null default now(),
  cancelled_at timestamptz,
  checked_in_at timestamptz,
  -- Checked in at the studio without booking first: took a free spot at the door.
  walk_in boolean not null default false,
  unique (environment, booking_number)
);
create index if not exists wellhub_bookings_session_idx on public.wellhub_bookings (session_id);
create index if not exists wellhub_bookings_user_idx on public.wellhub_bookings (environment, wellhub_user_id);

-- Every webhook delivery, once (Wellhub retries), with what we did about it.
create table if not exists public.wellhub_events (
  environment text not null check (environment in ('sandbox', 'production')),
  event_id text not null,
  event_type text not null,
  payload jsonb not null,
  outcome jsonb,
  received_at timestamptz not null default now(),
  primary key (environment, event_id)
);
create index if not exists wellhub_events_received_idx on public.wellhub_events (received_at desc);

create table if not exists public.wellhub_checkins (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('sandbox', 'production')),
  event_id text not null,
  wellhub_user_id text not null,
  full_name text,
  email text,
  product_id bigint,
  checked_in_at timestamptz not null,
  booking_id uuid references public.wellhub_bookings (id) on delete set null,
  session_id uuid references public.class_sessions (id) on delete set null,
  -- Access Control API: a validated check-in is what Wellhub pays the studio for.
  validated_at timestamptz,
  validate_error text,
  -- Why a check-in wasn't confirmed: no_class (nothing running now) or class_full.
  unmatched_reason text,
  created_at timestamptz not null default now(),
  unique (environment, event_id)
);

-- Admins can read everything (for support); nobody but the service role writes.
alter table public.wellhub_classes enable row level security;
alter table public.wellhub_slots enable row level security;
alter table public.wellhub_bookings enable row level security;
alter table public.wellhub_events enable row level security;
alter table public.wellhub_checkins enable row level security;
revoke all on public.wellhub_classes, public.wellhub_slots, public.wellhub_bookings, public.wellhub_events, public.wellhub_checkins from anon, authenticated;
grant select on public.wellhub_classes, public.wellhub_slots, public.wellhub_bookings, public.wellhub_events, public.wellhub_checkins to authenticated;
drop policy if exists wellhub_classes_admin on public.wellhub_classes;
create policy wellhub_classes_admin on public.wellhub_classes for select to authenticated using (public.is_admin());
drop policy if exists wellhub_slots_admin on public.wellhub_slots;
create policy wellhub_slots_admin on public.wellhub_slots for select to authenticated using (public.is_admin());
drop policy if exists wellhub_bookings_admin on public.wellhub_bookings;
create policy wellhub_bookings_admin on public.wellhub_bookings for select to authenticated using (public.is_admin());
drop policy if exists wellhub_events_admin on public.wellhub_events;
create policy wellhub_events_admin on public.wellhub_events for select to authenticated using (public.is_admin());
drop policy if exists wellhub_checkins_admin on public.wellhub_checkins;
create policy wellhub_checkins_admin on public.wellhub_checkins for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Booking requested: take a spot if there is one. Same booking number again (Wellhub retry) returns the
-- first answer. Returns what to tell Wellhub.
-- ---------------------------------------------------------------------------
create or replace function public.wellhub_request_booking(p_env text, p_booking_number text, p_slot_id bigint, p_class_id bigint,
  p_user_id text, p_name text, p_email text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.wellhub_bookings;
  m public.wellhub_slots;
  s public.class_sessions;
  v_reason text;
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

-- ---------------------------------------------------------------------------
-- Cancelled on Wellhub (in time or late): the spot goes back. Safe to repeat.
-- ---------------------------------------------------------------------------
create or replace function public.wellhub_cancel_booking(p_env text, p_booking_number text, p_late boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.wellhub_bookings;
begin
  select * into b from public.wellhub_bookings where environment = p_env and booking_number = p_booking_number for update;
  if not found then return jsonb_build_object('found', false); end if;
  if b.status in ('cancelled', 'late_cancelled', 'rejected', 'cancelled_by_studio', 'expired') then
    return jsonb_build_object('found', true, 'status', b.status, 'session_id', b.session_id, 'repeat', true);
  end if;
  if b.holds_spot and b.session_id is not null then
    perform 1 from public.class_sessions where id = b.session_id for update;
    update public.class_sessions set booked_count = greatest(booked_count - 1, 0) where id = b.session_id;
  end if;
  update public.wellhub_bookings
     set status = case when p_late then 'late_cancelled' else 'cancelled' end, holds_spot = false, cancelled_at = now()
   where id = b.id returning * into b;
  return jsonb_build_object('found', true, 'status', b.status, 'session_id', b.session_id, 'repeat', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- The class was cancelled (or taken off Wellhub) after its slot was deleted on Wellhub, which cancels the
-- Wellhub bookings there: release their spots here too.
-- ---------------------------------------------------------------------------
create or replace function public.wellhub_release_session(p_env text, p_session_id uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  perform 1 from public.class_sessions where id = p_session_id for update;
  with x as (
    update public.wellhub_bookings set status = 'cancelled_by_studio', holds_spot = false, cancelled_at = now()
     where environment = p_env and session_id = p_session_id and status = 'reserved'
     returning holds_spot
  ) select count(*) into n from x;
  update public.class_sessions set booked_count = greatest(booked_count - n, 0) where id = p_session_id and n > 0;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Wellhub rejects a booking itself when it has no answer from us within 15 minutes. If ours never got
-- through, give the spot back.
-- ---------------------------------------------------------------------------
create or replace function public.wellhub_expire_unanswered(p_env text)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b record;
  n int := 0;
begin
  for b in select id, session_id, holds_spot from public.wellhub_bookings
            where environment = p_env and answered_at is null and status = 'reserved'
              and requested_at < now() - interval '15 minutes'
            for update loop
    if b.holds_spot and b.session_id is not null then
      update public.class_sessions set booked_count = greatest(booked_count - 1, 0) where id = b.session_id;
    end if;
    update public.wellhub_bookings set status = 'expired', holds_spot = false, cancelled_at = now() where id = b.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Check-in from the Wellhub app, for a class running now (from 1 hour before it starts, like the studio's
-- own check-in, until it ends):
--  * with a Wellhub booking for it: marked as here;
--  * without one (a walk-in): takes a free spot in that class and is marked as here;
--  * nothing running, or the class is full: recorded, not matched.
-- Only matched check-ins are validated with Wellhub (validation is what Wellhub pays for).
-- ---------------------------------------------------------------------------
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

revoke execute on function public.wellhub_request_booking(text, text, bigint, bigint, text, text, text),
  public.wellhub_cancel_booking(text, text, boolean), public.wellhub_release_session(text, uuid),
  public.wellhub_expire_unanswered(text), public.wellhub_record_checkin(text, text, text, text, text, bigint, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.wellhub_request_booking(text, text, bigint, bigint, text, text, text),
  public.wellhub_cancel_booking(text, text, boolean), public.wellhub_release_session(text, uuid),
  public.wellhub_expire_unanswered(text), public.wellhub_record_checkin(text, text, text, text, text, bigint, timestamptz, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Class list for teachers: Wellhub guests holding a spot, listed separately (they have no Drop account).
-- Same as the live staff_roster, plus the "wellhub" list.
-- ---------------------------------------------------------------------------
create or replace function public.staff_roster(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  perform public._require_staff_dob();
  v := public._staff_roster(p_session_id);
  v := jsonb_set(v, '{bookings}', coalesce((
    select jsonb_agg(case when b.staff_free then x.e || '{"kind": "staff"}'::jsonb else x.e end order by x.ord)
    from jsonb_array_elements(v -> 'bookings') with ordinality x(e, ord)
    left join public.bookings b on b.id = (x.e ->> 'booking_id')::uuid
  ), '[]'::jsonb));
  return v || jsonb_build_object('wellhub', coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', wb.id, 'full_name', coalesce(wb.full_name, 'Wellhub member'), 'status', wb.status,
        'checked_in_at', wb.checked_in_at, 'booked_at', wb.requested_at, 'environment', wb.environment, 'walk_in', wb.walk_in)
      order by wb.full_name)
    from public.wellhub_bookings wb
    where wb.session_id = p_session_id and wb.holds_spot
  ), '[]'::jsonb));
end;
$$;
