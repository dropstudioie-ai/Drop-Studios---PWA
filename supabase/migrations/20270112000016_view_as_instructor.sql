-- Admin "Instructor view": like "Members view", a full admin can open the app as an
-- instructor (read-only) to see exactly what they see. The target may be a member
-- (role customer) or anyone linked to an active instructor profile.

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
  if target = real_id then return; end if;
  if not exists (select 1 from profiles where id = target and role = 'customer')
     and not exists (select 1 from instructors where profile_id = target and is_active) then return; end if;

  -- No exception blocks here: a subtransaction would undo the read-only switch.
  -- Read-only is set first, so nobody is ever impersonated read-write.
  perform set_config('transaction_read_only', 'on', true);
  perform set_config('request.jwt.claims',
    (coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
      || jsonb_build_object('sub', target::text, 'viewed_by', real_id::text))::text, true);
  perform set_config('request.jwt.claim.sub', target::text, true);
end;
$$;
