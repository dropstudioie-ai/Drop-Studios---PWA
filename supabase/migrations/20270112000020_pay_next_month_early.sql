-- Pay next month early: a monthly member who has used every class of the month
-- can pay the next month now instead of waiting for the payment date. The new
-- month (and its classes) starts today; the later payments move earlier too.
--
-- How it reaches Square (same path as a pause): the current Square subscription
-- is stopped at the end of its month (no charge on the old date) and a new one
-- for the remaining payments is started today, which charges the saved card now.
-- The Square webhook then issues the month's classes.

-- Can this member pay next month now? Null when yes, else the reason.
create or replace function public._pay_early_issue(sub public.member_subscriptions)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when sub.status <> 'active' then 'subscription_not_active'
    when sub.provider is distinct from 'square' then 'pay_early_unavailable'
    when sub.next_billing_on is null or sub.periods_paid >= sub.total_periods then 'no_payment_left'
    when sub.next_billing_on <= public._local_today() then 'payment_already_due'
    when exists (select 1 from public.memberships m where m.subscription_id = sub.id and m.admin_status = 'valid'
                 and m.expires_at > now() and m.classes_remaining > 0) then 'classes_still_left'
    when exists (select 1 from public.membership_pauses p join public.memberships m on m.id = p.membership_id
                 where m.subscription_id = sub.id and not p.is_cancelled and p.ends_on >= public._local_today()) then 'pause_scheduled'
  end;
$$;
revoke all on function public._pay_early_issue(public.member_subscriptions) from public, anon, authenticated;

-- For the app: whether to show the "Pay next month now" button.
create or replace function public.can_pay_early(p_subscription_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare sub public.member_subscriptions; v_issue text;
begin
  select * into sub from public.member_subscriptions where id = p_subscription_id;
  if not found or (sub.user_id <> auth.uid() and not public.is_admin()) then perform public._fail('subscription_not_found'); end if;
  v_issue := public._pay_early_issue(sub);
  return jsonb_build_object('ok', v_issue is null, 'issue', v_issue,
    'price_cents', (sub.plan_snapshot ->> 'price_cents')::int, 'currency', sub.plan_snapshot ->> 'currency',
    'class_count', (sub.plan_snapshot ->> 'class_count')::int, 'next_billing_on', sub.next_billing_on,
    'payments_left', sub.total_periods - sub.periods_paid);
end;
$$;
revoke all on function public.can_pay_early(uuid) from public, anon;
grant execute on function public.can_pay_early(uuid) to authenticated;

-- The member (or an admin) asks to pay next month now.
create or replace function public.request_pay_early(p_subscription_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare sub public.member_subscriptions; v_issue text; v_today date := public._local_today();
begin
  select * into sub from public.member_subscriptions where id = p_subscription_id for update;
  if not found or (sub.user_id <> auth.uid() and not public.is_admin()) then perform public._fail('subscription_not_found'); end if;
  v_issue := public._pay_early_issue(sub);
  if v_issue is not null then perform public._fail(v_issue); end if;

  update public.member_subscriptions
  set next_billing_on = v_today, current_period_ends_on = v_today,
      billing_sync_needed = not pending_restart
  where id = sub.id;
  perform public._audit('subscription_pay_early', 'subscription', sub.id::text,
    jsonb_build_object('previous_next_billing_on', sub.next_billing_on, 'next_billing_on', v_today,
                       'by_admin', sub.user_id <> auth.uid()));
  return jsonb_build_object('ok', true, 'previous_next_billing_on', sub.next_billing_on);
end;
$$;
revoke all on function public.request_pay_early(uuid) from public, anon;
grant execute on function public.request_pay_early(uuid) to authenticated;

-- Square couldn't be reached: put the payment date back as it was.
create or replace function public.revert_pay_early(p_subscription_id uuid, p_next_billing_on date)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.member_subscriptions
  set next_billing_on = p_next_billing_on, current_period_ends_on = p_next_billing_on, billing_sync_needed = false
  where id = p_subscription_id and next_billing_on = public._local_today();
  perform public._audit('subscription_pay_early_reverted', 'subscription', p_subscription_id::text,
    jsonb_build_object('next_billing_on', p_next_billing_on));
end;
$$;
revoke all on function public.revert_pay_early(uuid, date) from public, anon, authenticated;
grant execute on function public.revert_pay_early(uuid, date) to service_role;
