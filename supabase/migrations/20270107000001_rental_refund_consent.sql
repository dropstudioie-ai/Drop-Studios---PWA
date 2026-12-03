-- Rental refunds also need the owner's consent: a renter's cancellation leaves the refund
-- pending until an admin presses "Refund now" (an admin cancelling with a refund is consent).

create or replace function public.admin_pending_rental_refunds()
returns table (booking_id uuid, renter text, starts_at timestamptz, ends_at timestamptz, refund_cents int, refund_status text, cancelled_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  if not public.can_view_finance() then return; end if;
  return query
    select b.id, coalesce(p.full_name, 'Renter'), b.starts_at, b.ends_at, b.refund_cents, b.refund_status, b.cancelled_at
    from public.rental_bookings b left join public.profiles p on p.id = b.user_id
    where b.status = 'cancelled' and b.refund_status in ('pending', 'failed') and b.refund_cents > 0
    order by b.cancelled_at;
end;
$$;
revoke all on function public.admin_pending_rental_refunds() from public, anon;
grant execute on function public.admin_pending_rental_refunds() to authenticated;

-- What the refund function needs to send one pending rental refund (admin with finance access only).
create or replace function public.admin_rental_refund_info(p_booking_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.rental_bookings; pay public.payments;
begin
  perform public._require_admin();
  if not public.can_view_finance() then perform public._fail('forbidden'); end if;
  select * into b from public.rental_bookings where id = p_booking_id;
  if not found or b.status <> 'cancelled' or b.refund_status not in ('pending', 'failed') or not (b.refund_cents > 0) then perform public._fail('nothing_to_refund'); end if;
  select * into pay from public.payments where id = b.payment_id;
  if not found then perform public._fail('payment_not_found'); end if;
  return jsonb_build_object('payment_id', pay.id, 'amount_cents', b.refund_cents, 'currency', pay.currency, 'provider', pay.provider,
    'provider_payment_id', pay.provider_payment_id, 'provider_payment_ref', pay.provider_payment_ref, 'user_id', b.user_id,
    'starts_at', b.starts_at, 'ends_at', b.ends_at);
end;
$$;
revoke all on function public.admin_rental_refund_info(uuid) from public, anon;
grant execute on function public.admin_rental_refund_info(uuid) to authenticated;

-- A failed attempt can be retried.
create or replace function public.record_rental_refund(p_booking_id uuid, p_ok boolean)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.rental_bookings set refund_status = case when p_ok then 'refunded' else 'failed' end
  where id = p_booking_id and refund_status in ('pending', 'failed');
$$;
revoke all on function public.record_rental_refund(uuid, boolean) from public, anon, authenticated;
grant execute on function public.record_rental_refund(uuid, boolean) to service_role;

create or replace function public.admin_approvals()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_fin boolean;
begin
  perform public._require_admin();
  v_fin := public.can_view_finance();
  return jsonb_build_object(
    'workshops', (select count(*) from public.studio_events where status = 'pending'),
    'time_off', (select count(*) from public.instructor_time_off where status = 'pending' and ends_on >= public._local_today()),
    'rentals', (select count(*) from public.rental_bookings where status = 'pending_approval' and starts_at > now()),
    'rental_blocks', (select count(distinct title) from public.rental_blocks
                      where confirmed_at is null and confirm_by is not null and starts_at > now()),
    'rental_blocks_by', (select min(confirm_by) from public.rental_blocks
                         where confirmed_at is null and confirm_by is not null and starts_at > now()),
    'dm_drafts', (select count(*) from public.assistant_messages where status = 'draft'),
    'comment_drafts', (select count(*) from public.assistant_comments where reply_status = 'draft' and reply_text is not null),
    'questions', (select count(*) from public.assistant_guidance where status = 'open'),
    'payments_to_review', case when v_fin then (select count(*) from public.payments where review_reason is not null) else 0 end,
    'refunds', case when v_fin then (select count(*) from public.ticket_choices where status = 'refund') else 0 end,
    'rental_refunds', case when v_fin then (select count(*) from public.rental_bookings where status = 'cancelled' and refund_status in ('pending', 'failed') and refund_cents > 0) else 0 end,
    'refund_requests', case when v_fin then (select count(*) from public.ticket_choices where status = 'refund_requested') else 0 end,
    'cancel_requests', (select count(*) from public.cancel_requests where status = 'pending'),
    'held_moves', (select count(*) from public.old_app_pending_moves where held_at is not null and applied_at is null and declined_at is null)
  );
end;
$function$;
