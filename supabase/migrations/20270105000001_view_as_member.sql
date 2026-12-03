-- Admin "Members view": the app runs as a chosen member, read-only.
-- PostgREST calls public.pre_request() before every API request. When a full
-- admin sends the header x-view-as: <member id>, the request runs as that
-- member (so every screen shows exactly what they see) inside a READ ONLY
-- transaction, so nothing can be booked, cancelled, paid or changed.

create or replace function public.pre_request()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  hdr text := nullif(current_setting('request.headers', true), '');
  target_txt text;
  target uuid;
  real_id uuid;
begin
  if hdr is null then return; end if;
  target_txt := hdr::jsonb ->> 'x-view-as';
  if target_txt is null or target_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return; end if;
  real_id := auth.uid();
  if real_id is null then return; end if;
  if not exists (select 1 from profiles where id = real_id and role = 'admin') then return; end if;
  target := target_txt::uuid;
  if not exists (select 1 from profiles where id = target and role = 'customer') then return; end if;

  -- No exception blocks here: a subtransaction would undo the read-only switch.
  -- Read-only is set first, so a member is never impersonated read-write.
  perform set_config('transaction_read_only', 'on', true);
  perform set_config('request.jwt.claims',
    (coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
      || jsonb_build_object('sub', target::text, 'viewed_by', real_id::text))::text, true);
  perform set_config('request.jwt.claim.sub', target::text, true);
end;
$$;

revoke all on function public.pre_request() from public;
grant execute on function public.pre_request() to anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'grant execute on function public.pre_request() to authenticator';
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.pre_request''';
    perform pg_notify('pgrst', 'reload config');
  end if;
end $$;

-- Members the admin can view the app as: active members first.
create or replace function public.admin_preview_members(p_query text default null)
returns table (id uuid, full_name text, email text, plan_name text, classes_remaining int, expires_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.full_name, u.email::text, m.plan_name, m.classes_remaining, m.expires_at
  from profiles p
  join auth.users u on u.id = p.id
  left join lateral (
    select mm.plan_name, mm.classes_remaining, mm.expires_at
    from memberships mm
    where mm.user_id = p.id and mm.admin_status = 'valid' and not mm.is_test
      and (mm.expires_at is null or mm.expires_at > now())
    order by mm.expires_at nulls last limit 1
  ) m on true
  where public.is_admin() and p.role = 'customer'
    and (p_query is null or p_query = '' or p.full_name ilike '%' || p_query || '%' or u.email ilike '%' || p_query || '%')
  order by (m.plan_name is null), p.full_name
  limit 30;
$$;
revoke all on function public.admin_preview_members(text) from public;
grant execute on function public.admin_preview_members(text) to authenticated;
