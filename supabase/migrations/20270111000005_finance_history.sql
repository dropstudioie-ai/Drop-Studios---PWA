-- Historical sales figures (e.g. from Glofox reports before the Drop app), for admins only.
-- Amounts are in cents. Monthly rows read off a chart are marked is_estimate.
create table if not exists public.finance_history (
  id bigint generated always as identity primary key,
  source text not null default 'glofox',
  period_kind text not null check (period_kind in ('year', 'month')),
  period_start date not null,
  gross_cents bigint,
  net_cents bigint,
  failed_cents bigint,
  refunded_cents bigint,
  pending_cents bigint,
  forgiven_cents bigint,
  is_estimate boolean not null default false,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, period_kind, period_start)
);

alter table public.finance_history enable row level security;
revoke all on public.finance_history from anon;
drop policy if exists finance_history_admin on public.finance_history;
create policy finance_history_admin on public.finance_history for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
