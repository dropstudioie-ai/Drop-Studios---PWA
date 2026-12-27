-- Workshop tickets: a member can cancel up to 7 days before the event and ask for a refund
-- (the studio approves every refund). Within 7 days of the event tickets are non-refundable.
create or replace function public.cancel_ticket(p_booking_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.bookings; s public.class_sessions; pay public.payments; c public.ticket_choices;
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  select * into b from public.bookings where id = p_booking_id and user_id = auth.uid();
  if not found then perform public._fail('booking_not_found'); end if;
  if b.status <> 'booked' then perform public._fail('booking_not_active'); end if;
  select * into pay from public.payments where id = b.payment_id;
  if not found or pay.kind <> 'ticket' or pay.status <> 'succeeded' then perform public._fail('ticket_contact_studio'); end if;
  select * into s from public.class_sessions where id = b.session_id;
  if s.starts_at - interval '7 days' < now() then perform public._fail('ticket_refund_too_late'); end if;

  perform public._cancel_booking(b.id, false, 'Cancelled by member: refund requested', false);
  select * into c from public.ticket_choices where booking_id = b.id;
  if c.id is null then perform public._fail('ticket_contact_studio'); end if;
  update public.ticket_choices set by_member = true, status = 'refund_requested', decided_by = auth.uid(), decided_at = now() where id = c.id;
  -- They already chose: no "credit or refund?" email.
  delete from public.notification_outbox where dedupe_key = 'ticket_choice:' || c.id and sent_at is null;
  perform public._audit('refund_requested', 'payment', pay.id::text, jsonb_build_object('choice_id', c.id, 'booking_id', b.id));
  perform public._assistant_notify_owner('ticket_refund_requested', jsonb_build_object('choice_id', c.id, 'user_id', c.user_id,
    'member', (select full_name from public.profiles where id = c.user_id), 'title', c.class_title, 'starts_at', c.class_starts_at,
    'amount_cents', c.amount_cents, 'needs_approval', true), 'ticket_refund:' || c.id);
  return jsonb_build_object('choice', 'refund_requested');
end;
$$;
revoke all on function public.cancel_ticket(uuid) from public, anon;
grant execute on function public.cancel_ticket(uuid) to authenticated;
