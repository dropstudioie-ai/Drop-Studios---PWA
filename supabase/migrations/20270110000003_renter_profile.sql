-- Admin: tap a renter to see their details, totals and full rental history,
-- and set or clear the owner's flag on them (the "always review" list).

create or replace function public.admin_renter(p_user_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  p public.profiles;
begin
  perform public._require_admin();
  select * into p from public.profiles where id = p_user_id;
  if not found then perform public._fail('user_not_found'); end if;
  return jsonb_build_object(
    'user_id', p.id, 'full_name', p.full_name, 'email', p.email, 'phone', p.phone, 'created_at', p.created_at, 'avatar_path', p.avatar_path,
    'flag', (select jsonb_build_object('note', a.note, 'created_at', a.created_at) from public.rental_always_review a where a.user_id = p.id),
    'is_member', exists (select 1 from public.memberships m where m.user_id = p.id and m.admin_status = 'valid' and (m.expires_at is null or m.expires_at > now())),
    'stats', (select jsonb_build_object(
        'bookings', count(*),
        'confirmed', count(*) filter (where b.status = 'confirmed'),
        'cancelled', count(*) filter (where b.status = 'cancelled' and b.payment_id is not null),
        'paid_cents', coalesce(sum(b.total_cents) filter (where b.payment_id is not null and b.status in ('confirmed', 'cancelled')), 0),
        'refunded_cents', coalesce(sum(b.refund_cents) filter (where b.status = 'cancelled'), 0),
        'late_cancels', count(*) filter (where b.status = 'cancelled' and b.payment_id is not null and b.cancelled_at > b.starts_at - interval '14 days'))
      from public.rental_bookings b where b.user_id = p.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object(
        'booking_id', b.id, 'starts_at', b.starts_at, 'ends_at', b.ends_at, 'status', b.status, 'total_cents', b.total_cents,
        'paid', b.payment_id is not null, 'refund_cents', b.refund_cents, 'refund_status', b.refund_status,
        'cancelled_at', b.cancelled_at, 'cancel_reason', b.cancel_reason, 'created_at', b.created_at,
        'purpose', b.purpose, 'group_name', b.group_name, 'people', b.people, 'is_party', b.is_party, 'series', b.series_id is not null)
        order by b.starts_at desc), '[]')
      from public.rental_bookings b where b.user_id = p.id)
  );
end;
$$;
revoke all on function public.admin_renter(uuid) from public, anon;
grant execute on function public.admin_renter(uuid) to authenticated;

-- Flag a renter (their bookings always need the owner's approval, with this note shown), or clear it with null.
create or replace function public.admin_set_renter_flag(p_user_id uuid, p_note text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  if nullif(trim(coalesce(p_note, '')), '') is null then
    delete from public.rental_always_review where user_id = p_user_id;
  else
    insert into public.rental_always_review (user_id, note, created_by) values (p_user_id, trim(p_note), auth.uid())
    on conflict (user_id) do update set note = excluded.note;
  end if;
  perform public._audit('renter_flag_set', 'profile', p_user_id::text, jsonb_build_object('note', p_note));
end;
$$;
revoke all on function public.admin_set_renter_flag(uuid, text) from public, anon;
grant execute on function public.admin_set_renter_flag(uuid, text) to authenticated;

-- The bookings list carries the renter's id so their name can open their profile.
create or replace function public.admin_rentals(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return (select coalesce(jsonb_agg(public._rental_payload(b) || jsonb_build_object('status', b.status, 'series_id', b.series_id, 'month_key', b.month_key,
      'hold_expires_at', b.hold_expires_at, 'refund_cents', b.refund_cents, 'refund_status', b.refund_status, 'paid', b.payment_id is not null and b.status = 'confirmed',
      'created_at', b.created_at, 'cancel_reason', b.cancel_reason, 'user_id', b.user_id,
      'renter_note', (select a.note from public.rental_always_review a where a.user_id = b.user_id)) order by b.starts_at), '[]')
    from public.rental_bookings b where b.starts_at < p_to and b.ends_at > p_from);
end;
$$;
