-- Finance page: historical figures are for admins with finance access only (managers can't see them),
-- and the Drop app's own sales are summed month by month.
drop policy if exists finance_history_admin on public.finance_history;
drop policy if exists finance_history_finance on public.finance_history;
create policy finance_history_finance on public.finance_history for all to authenticated
  using (public.can_view_finance()) with check (public.can_view_finance());

create or replace function public.admin_finance_app_monthly()
returns table (month date, kind text, sales int, gross_cents bigint, refunded_cents bigint, fee_cents bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_finance();
  return query
    select date_trunc('month', coalesce(p.completed_at, p.created_at) at time zone 'Europe/Dublin')::date,
      p.kind::text,
      count(*)::int,
      sum(p.amount_cents)::bigint,
      sum(case when p.status = 'refunded' then p.amount_cents else 0 end)::bigint,
      sum(coalesce(p.provider_fee_cents, 0))::bigint
    from public.payments p
    where p.status in ('succeeded', 'refunded') and not p.is_test
    group by 1, 2
    order by 1, 2;
end;
$$;
revoke all on function public.admin_finance_app_monthly() from public, anon;
grant execute on function public.admin_finance_app_monthly() to authenticated;
