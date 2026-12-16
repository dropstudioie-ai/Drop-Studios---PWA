-- Drop 2026 Recap gifts, revealed at the end of each member's recap video.
--
-- 1. 10% back: members with an active membership on 20 December 2026 get 10% of their next
--    membership payment (a one-off pack or their monthly subscription charge) made by
--    31 January 2027 refunded to their card automatically (subscription-jobs sends it).
-- 2. Top 10: the ten adult members who danced the most classes in 2026 (ties share a place)
--    get a free January class with a free friend (a 1-class pass with "bring a friend free").
--
-- Who qualifies is frozen on 20 December at 00:00 (the first drop-recap-gifts run that day). Before then the recap shows
-- what a member would get if things stay as they are, so admins can preview it.

create table if not exists public.recap_gifts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  year int not null default 2026,
  cashback_percent int,                      -- null: no 10% back (no active membership on 20 Dec)
  cashback_payment_id uuid references public.payments (id),
  cashback_cents int,
  cashback_status text check (cashback_status in ('pending', 'sent', 'failed')),
  cashback_sent_at timestamptz,
  cashback_error text,
  top_rank int,                              -- 1–10 for the top dancers, else null
  classes int not null default 0,
  friend_membership_id uuid references public.memberships (id),
  created_at timestamptz not null default now()
);
alter table public.recap_gifts enable row level security;
drop policy if exists recap_gifts_read on public.recap_gifts;
create policy recap_gifts_read on public.recap_gifts for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- The 10% back counts membership payments in this window (Dublin time).
create or replace function public._recap_window() returns tstzrange language sql stable as $$
  select tstzrange('2026-12-20 00:00 Europe/Dublin'::timestamptz, '2027-02-01 00:00 Europe/Dublin'::timestamptz);
$$;

/** Adult members (no teens, no staff, no test accounts) and the gift each one gets. */
create or replace function public._recap_gift_candidates()
returns table (user_id uuid, classes int, top_rank int, cashback boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  with adults as (
    select p.id, lower(p.email) em from public.profiles p
    where p.role = 'customer' and p.email is not null
      and not exists (select 1 from public.teen_details t where t.teen_id = p.id)
      and (p.date_of_birth is null or p.date_of_birth <= date '2026-12-20' - interval '18 years')
  ),
  counted as (
    select a.id, count(y.*)::int n from adults a left join public._year_classes(2026) y on y.em = a.em group by a.id
  ),
  ranked as (select id, n, rank() over (order by n desc)::int rk from counted where n > 0),
  active as (
    select distinct m.user_id from public.memberships m
    where not m.is_test and not m.friend_pass and m.admin_status = 'valid' and m.plan_name <> 'Class credit'
      and m.activated_at <= '2026-12-20 00:00 Europe/Dublin' and m.expires_at > '2026-12-20 00:00 Europe/Dublin'
  )
  select c.id, c.n, case when r.rk <= 10 then r.rk end, c.id in (select user_id from active)
  from counted c left join ranked r on r.id = c.id
  where (r.rk <= 10) or c.id in (select user_id from active);
$$;
revoke all on function public._recap_gift_candidates() from public, anon, authenticated;

/** 20 December: freeze who gets what. Safe to run again. */
create or replace function public.grant_recap_gifts_2026() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if now() < '2026-12-20 00:00 Europe/Dublin' or now() >= '2027-02-01 00:00 Europe/Dublin' then return 0; end if;
  if exists (select 1 from public.recap_gifts where year = 2026) then return 0; end if;   -- frozen on the first run
  insert into public.recap_gifts (user_id, cashback_percent, top_rank, classes)
  select c.user_id, case when c.cashback then 10 end, c.top_rank, c.classes from public._recap_gift_candidates() c
  on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  perform public._audit('recap_gifts_granted', 'recap_gifts', '2026', jsonb_build_object('members', n));
  -- Payments made since 00:00 on 20 December, before this ran.
  perform public._recap_claim_cashback(p.id) from public.payments p
  where p.kind = 'membership' and p.status = 'succeeded' and p.created_at <@ public._recap_window();
  return n;
end;
$$;
revoke all on function public.grant_recap_gifts_2026() from public, anon, authenticated;

/** 1 January: the top 10 get their free class with a free friend, for January. Safe to run again. */
create or replace function public.grant_recap_friend_passes() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  g public.recap_gifts;
  pl public.membership_plans;
  v_snap jsonb;
  v_pay public.payments;
  v_m uuid;
  n int := 0;
begin
  if now() < '2027-01-01 00:00 Europe/Dublin' or now() >= '2027-02-01 00:00 Europe/Dublin' then return 0; end if;
  select * into pl from public.membership_plans where code = 'multi-5';
  v_snap := jsonb_build_object('plan_id', pl.id, 'plan_code', pl.code, 'plan_name', 'Top 10 gift', 'currency', 'EUR',
    'style_access', 'multi', 'selected_style_id', null,
    'allowed_style_ids', (select coalesce(jsonb_agg(id order by sort_order), '[]') from public.dance_styles where is_active),
    'excluded_template_ids', '[]'::jsonb);
  for g in select * from public.recap_gifts where top_rank is not null and friend_membership_id is null for update loop
    v_pay := null;
    insert into public.payments (user_id, plan_id, plan_snapshot, amount_cents, currency, provider, is_test, status,
                                 idempotency_key, completed_at, kind)
    values (g.user_id, pl.id, v_snap, 0, 'EUR', 'manual', false, 'succeeded', 'recap-top10:' || g.user_id, now(), 'membership')
    on conflict do nothing
    returning * into v_pay;
    if v_pay.id is null then continue; end if;
    v_m := public._grant_membership(g.user_id, v_pay, v_snap, 1, '2027-02-01 00:00 Europe/Dublin', null, 'grant_reward',
      'Drop 2026 Recap: top 10 dancer', 'Top 10 gift · 1 class + a friend free');
    update public.memberships set friend_pass = true where id = v_m;
    update public.recap_gifts set friend_membership_id = v_m where user_id = g.user_id;
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    values (g.user_id, 'studio_message', jsonb_build_object(
      'subject', 'Your top 10 gift is ready 🏆',
      'body', 'You were one of Drop''s top 10 dancers of 2026, so January starts with a gift: one free class for you and a friend. Book any January class with your "Top 10 gift" pass and add your friend''s name. Valid until 31 January.',
      'signoff', 'Drop Studios', 'url', '/classes'), 'recap-top10:' || g.user_id)
    on conflict (dedupe_key) do nothing;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.grant_recap_friend_passes() from public, anon, authenticated;

/** The first membership payment in the window earns the 10% back (paid payments only, never the €0 ones). */
create or replace function public._recap_claim_cashback(p_payment_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.payments;
begin
  select * into p from public.payments where id = p_payment_id;
  if not found or p.kind <> 'membership' or p.status <> 'succeeded' or p.is_test or p.provider <> 'square'
     or coalesce(p.amount_cents, 0) <= 0 or not (p.created_at <@ public._recap_window()) then return; end if;
  update public.recap_gifts
  set cashback_payment_id = p.id, cashback_cents = round(p.amount_cents * cashback_percent / 100.0)::int, cashback_status = 'pending'
  where user_id = p.user_id and cashback_percent is not null and cashback_payment_id is null;
end;
$$;
revoke all on function public._recap_claim_cashback(uuid) from public, anon, authenticated;

create or replace function public._recap_payment_trigger() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'succeeded' and new.kind = 'membership' then perform public._recap_claim_cashback(new.id); end if;
  return new;
end;
$$;
revoke all on function public._recap_payment_trigger() from public, anon, authenticated;
drop trigger if exists payments_recap_cashback on public.payments;
create trigger payments_recap_cashback after insert or update of status on public.payments
  for each row execute function public._recap_payment_trigger();

/** subscription-jobs: the 10% refunds to send now, and recording how each went. */
create or replace function public.recap_cashbacks_due()
returns table (user_id uuid, payment_id uuid, cashback_cents int, amount_cents int, currency text, provider_payment_id text, provider_payment_ref text)
language sql stable security definer set search_path = public, pg_temp as $$
  select g.user_id, p.id, g.cashback_cents, p.amount_cents, p.currency, p.provider_payment_id, p.provider_payment_ref
  from public.recap_gifts g join public.payments p on p.id = g.cashback_payment_id
  where g.cashback_status = 'pending' and p.status = 'succeeded'
    and p.completed_at < now() - interval '10 minutes';   -- let the card payment settle first
$$;
revoke all on function public.recap_cashbacks_due() from public, anon, authenticated;
grant execute on function public.recap_cashbacks_due() to service_role;

create or replace function public.recap_cashback_result(p_user_id uuid, p_ok boolean, p_error text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare g public.recap_gifts;
begin
  update public.recap_gifts
  set cashback_status = case when p_ok then 'sent' else 'failed' end,
      cashback_sent_at = case when p_ok then now() end, cashback_error = left(p_error, 300)
  where user_id = p_user_id and cashback_status = 'pending'
  returning * into g;
  if not found then return; end if;
  perform public._audit(case when p_ok then 'recap_cashback_sent' else 'recap_cashback_failed' end, 'payment', g.cashback_payment_id::text,
    jsonb_build_object('user_id', g.user_id, 'amount_cents', g.cashback_cents, 'error', p_error));
  if p_ok then
    insert into public.notification_outbox (user_id, kind, payload, dedupe_key)
    values (g.user_id, 'studio_message', jsonb_build_object(
      'subject', 'Your 10% back is on its way 🎁',
      'body', format('Thanks for dancing with Drop in 2026! As promised in your Drop Recap, we''ve refunded 10%% of your membership payment (€%s) to your card. It can take 5–10 working days to show on your statement.',
                     to_char(g.cashback_cents / 100.0, 'FM990.00')),
      'signoff', 'Drop Studios', 'url', '/me'), 'recap-cashback:' || g.user_id)
    on conflict (dedupe_key) do nothing;
  end if;
end;
$$;
revoke all on function public.recap_cashback_result(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.recap_cashback_result(uuid, boolean, text) to service_role;

/** A member's recap gift (their own; admins can look at anyone's). Before 20 Dec it's a preview of what they'd get. */
create or replace function public.my_recap_gift(p_user_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := coalesce(p_user_id, auth.uid());
  g public.recap_gifts;
  c record;
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  if p_user_id is not null and p_user_id <> auth.uid() and not public.is_admin() then perform public._fail('forbidden'); end if;
  if exists (select 1 from public.teen_details t where t.teen_id = v_uid) then return null; end if;
  select * into g from public.recap_gifts where user_id = v_uid;
  if found then
    return jsonb_build_object('cashback_percent', g.cashback_percent, 'cashback_status', g.cashback_status, 'cashback_cents', g.cashback_cents,
      'top_rank', g.top_rank, 'friend_pass', g.top_rank is not null, 'until', '2027-01-31', 'preview', false);
  end if;
  if now() >= '2026-12-20 00:00 Europe/Dublin' then return null; end if;
  select * into c from public._recap_gift_candidates() x where x.user_id = v_uid;
  if not found then return null; end if;
  return jsonb_build_object('cashback_percent', case when c.cashback then 10 end, 'cashback_status', null, 'cashback_cents', null,
    'top_rank', c.top_rank, 'friend_pass', c.top_rank is not null, 'until', '2027-01-31', 'preview', true);
end;
$$;
revoke all on function public.my_recap_gift(uuid) from public, anon;
grant execute on function public.my_recap_gift(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule('drop-recap-gifts') from cron.job where jobname = 'drop-recap-gifts'$q$;
    -- Hourly from 20 Dec to 31 Jan; each run only does what's still to do.
    execute $q$select cron.schedule('drop-recap-gifts', '11 * * * *', 'select public.grant_recap_gifts_2026(); select public.grant_recap_friend_passes();')$q$;
  end if;
end $$;
