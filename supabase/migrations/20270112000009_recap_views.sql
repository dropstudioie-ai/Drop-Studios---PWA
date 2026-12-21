-- "Your Drop 2026": who opens their recap and when, how far they get, and when each top-10 member
-- first sees their collectible figure (the owner gets an alert the first time). Members only log their own.
create table if not exists public.recap_views (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  year int not null default 2026,
  first_opened_at timestamptz not null default now(),
  last_opened_at timestamptz not null default now(),
  opens int not null default 1,
  top10_seen_at timestamptz,   -- saw their "Drop 2026 top 10" screen (top 10 only)
  reached_end_at timestamptz,  -- got to the share screen
  video_made_at timestamptz,
  shared_at timestamptz
);
alter table public.recap_views enable row level security;
drop policy if exists recap_views_admin on public.recap_views;
create policy recap_views_admin on public.recap_views for select to authenticated using (public.is_admin());

/** Called by the member's app: 'open', 'top10', 'end', 'video' or 'share'. Staff previewing don't count. */
create or replace function public.log_recap_event(p_event text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_first boolean;
  v_rank int;
begin
  if v_uid is null or public.is_staff() or p_event not in ('open', 'top10', 'end', 'video', 'share') then return; end if;
  insert into public.recap_views (user_id) values (v_uid)
  on conflict (user_id) do update set
    opens = recap_views.opens + case when p_event = 'open' and recap_views.last_opened_at < now() - interval '2 minutes' then 1 else 0 end,
    last_opened_at = case when p_event = 'open' then now() else recap_views.last_opened_at end;
  if p_event = 'top10' then
    update public.recap_views set top10_seen_at = now() where user_id = v_uid and top10_seen_at is null returning true into v_first;
    select g.top_rank into v_rank from public.recap_gifts g where g.user_id = v_uid;
    if v_first and v_rank is not null then
      perform public._assistant_notify_owner('recap_top10_seen',
        (select jsonb_build_object('name', p.full_name, 'rank', v_rank, 'at', now()) from public.profiles p where p.id = v_uid),
        'recap_top10_seen:' || v_uid);
    end if;
  elsif p_event = 'end' then update public.recap_views set reached_end_at = coalesce(reached_end_at, now()) where user_id = v_uid;
  elsif p_event = 'video' then update public.recap_views set video_made_at = coalesce(video_made_at, now()) where user_id = v_uid;
  elsif p_event = 'share' then update public.recap_views set shared_at = coalesce(shared_at, now()) where user_id = v_uid;
  end if;
end $$;
revoke all on function public.log_recap_event(text) from public, anon;
grant execute on function public.log_recap_event(text) to authenticated;

/** Admin: how many members with a recap have opened it, day by day, and each top-10 member's exact times. */
create or replace function public.admin_recap_stats() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  with members as ( -- adult members in the app with at least one class in 2026: everyone who has a recap
    select distinct p.id, p.full_name from public.profiles p
    join public._year_classes(2026) y on y.em = lower(p.email)
    where p.role = 'customer' and p.email is not null
      and not exists (select 1 from public.teen_details t where t.teen_id = p.id)
      and (p.date_of_birth is null or p.date_of_birth <= date '2026-12-20' - interval '18 years')
  ),
  seen as (select v.* from public.recap_views v join members m on m.id = v.user_id),
  days as (
    select d, n, sum(n) over (order by d) total
    from (select (first_opened_at at time zone 'Europe/Dublin')::date d, count(*) n from seen group by 1) x
  )
  select jsonb_build_object(
    'members', (select count(*) from members),
    'opened', (select count(*) from seen),
    'reached_end', (select count(*) from seen where reached_end_at is not null),
    'videos', (select count(*) from seen where video_made_at is not null),
    'shared', (select count(*) from seen where shared_at is not null),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'opened', n, 'total', total) order by d) from days), '[]'),
    'top10', coalesce((select jsonb_agg(jsonb_build_object('rank', g.top_rank, 'name', p.full_name,
        'first_opened_at', v.first_opened_at, 'top10_seen_at', v.top10_seen_at, 'last_opened_at', v.last_opened_at,
        'opens', v.opens, 'video_made_at', v.video_made_at, 'shared_at', v.shared_at) order by g.top_rank, p.full_name)
      from public.recap_gifts g join public.profiles p on p.id = g.user_id left join public.recap_views v on v.user_id = g.user_id
      where g.top_rank is not null), '[]')
  ) into v;
  return v;
end $$;
revoke all on function public.admin_recap_stats() from public, anon;
grant execute on function public.admin_recap_stats() to authenticated;
