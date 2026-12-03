-- Refunds for cancelled paid classes stay pending until Square confirms them.
--   refund      : member chose a refund; nothing sent yet (admin presses "Refund now")
--   refund_sent : refund sent to Square from the app; waiting for Square's confirmation
--   refunded    : Square confirmed the full refund (set automatically from the payment)
alter table public.ticket_choices drop constraint if exists ticket_choices_status_check;
alter table public.ticket_choices add constraint ticket_choices_status_check
  check (status in ('waiting', 'credit', 'refund', 'refund_sent', 'refunded', 'refund_requested'));
alter table public.ticket_choices add column if not exists refund_sent_at timestamptz;

-- After the app has sent the refund to Square: mark it pending confirmation and tell the member.
create or replace function public.admin_ticket_refund_sent(p_choice_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare c public.ticket_choices;
begin
  perform public._require_admin();
  if not public.can_view_finance() then perform public._fail('forbidden'); end if;
  select * into c from public.ticket_choices where id = p_choice_id for update;
  if not found or c.status not in ('refund', 'refund_requested') then perform public._fail('choice_not_found'); end if;
  update public.ticket_choices
    set status = case when exists (select 1 from public.payments where id = c.payment_id and status = 'refunded') then 'refunded' else 'refund_sent' end,
        refund_sent_at = now(), decided_by = coalesce(c.decided_by, auth.uid()), decided_at = coalesce(c.decided_at, now())
    where id = c.id;
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  values (c.user_id, 'refund_decided', jsonb_build_object('approved', true, 'title', c.class_title, 'starts_at', c.class_starts_at,
    'amount_cents', c.amount_cents, 'studio_cancelled', c.status = 'refund'), 'refund_decided:' || c.id)
  on conflict (dedupe_key) do nothing;
  perform public._audit('ticket_refund_sent', 'ticket_choice', c.id::text, jsonb_build_object('payment_id', c.payment_id, 'user_id', c.user_id));
end;
$$;
revoke all on function public.admin_ticket_refund_sent(uuid) from public, anon;
grant execute on function public.admin_ticket_refund_sent(uuid) to authenticated;

-- Approving a member's refund request now also waits for Square's confirmation.
create or replace function public.admin_decide_refund_request(p_choice_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare c public.ticket_choices; r jsonb;
begin
  perform public._require_admin();
  if not public.can_view_finance() then perform public._fail('forbidden'); end if;
  select * into c from public.ticket_choices where id = p_choice_id for update;
  if not found or c.status <> 'refund_requested' then perform public._fail('choice_not_found'); end if;
  if p_approve then
    update public.ticket_choices
      set status = case when exists (select 1 from public.payments where id = c.payment_id and status = 'refunded') then 'refunded' else 'refund_sent' end,
          refund_sent_at = now(), decided_by = auth.uid(), decided_at = now()
      where id = c.id;
    r := jsonb_build_object('status', 'refund_sent');
  else
    r := public._decide_ticket_choice(c.id, true, auth.uid());
  end if;
  insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
  values (c.user_id, 'refund_decided', jsonb_build_object('approved', p_approve, 'title', c.class_title, 'starts_at', c.class_starts_at,
    'amount_cents', c.amount_cents, 'note', nullif(btrim(coalesce(p_note, '')), ''), 'credit_expires_at', r ->> 'expires_at'), 'refund_decided:' || c.id)
  on conflict (dedupe_key) do nothing;
  perform public._audit(case when p_approve then 'refund_approved' else 'refund_declined' end, 'ticket_choice', c.id::text, jsonb_build_object('note', p_note));
  return r;
end;
$$;

-- "Refunded" can no longer be ticked by hand: only Square's confirmation sets it.
create or replace function public.admin_mark_ticket_refunded(p_choice_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._require_admin();
  if not exists (select 1 from public.ticket_choices tc join public.payments p on p.id = tc.payment_id
                 where tc.id = p_choice_id and p.status = 'refunded') then
    perform public._fail('refund_not_confirmed');
  end if;
  update public.ticket_choices set status = 'refunded' where id = p_choice_id and status in ('refund', 'refund_sent');
  perform public._audit('ticket_refunded', 'ticket_choice', p_choice_id::text, '{}'::jsonb);
end;
$$;

-- Square's refund webhook marks the payment refunded: close the matching refund.
create or replace function public._ticket_refund_confirmed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.ticket_choices set status = 'refunded'
  where payment_id = new.id and status in ('refund', 'refund_sent', 'refund_requested');
  return new;
end;
$$;
drop trigger if exists ticket_refund_confirmed on public.payments;
create trigger ticket_refund_confirmed after update of status on public.payments
  for each row when (new.status = 'refunded' and old.status is distinct from 'refunded')
  execute function public._ticket_refund_confirmed();

-- Refunds ticked by hand before this change, with no refund recorded by Square, go back to pending.
update public.ticket_choices tc set status = 'refund'
from public.payments p
where p.id = tc.payment_id and tc.status = 'refunded' and p.status <> 'refunded';
