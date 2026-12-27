-- Studio closures (holidays and the like). Memberships are paused for a closure in one batch, but a
-- membership bought or activated during the closure was left active and lost days. Now any
-- membership activated while the studio is closed is paused from that day to the end of the closure,
-- which moves its end date back by the same number of days.
create table if not exists public.studio_closures (
  id uuid primary key default gen_random_uuid(),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  reason text not null,
  created_at timestamptz not null default now()
);
alter table public.studio_closures enable row level security;
drop policy if exists "staff read closures" on public.studio_closures;
create policy "staff read closures" on public.studio_closures for select to authenticated using (public.is_staff());
drop policy if exists "admins manage closures" on public.studio_closures;
create policy "admins manage closures" on public.studio_closures for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public._closure_auto_pause()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.studio_closures;
  v_day date;
begin
  if new.activated_at is null or new.is_test or new.admin_status <> 'valid' then return new; end if;
  if tg_op = 'UPDATE' and old.activated_at is not null then return new; end if;
  v_day := (new.activated_at at time zone 'Europe/Dublin')::date;
  select * into c from public.studio_closures where v_day between starts_on and ends_on order by ends_on desc limit 1;
  if not found then return new; end if;
  if exists (select 1 from public.membership_pauses p where p.membership_id = new.id and not p.is_cancelled
             and p.starts_on <= c.ends_on and p.ends_on >= v_day) then return new; end if;
  begin
    insert into public.membership_pauses (membership_id, user_id, starts_on, ends_on, original_ends_on, reason, created_by)
    values (new.id, new.user_id, v_day, c.ends_on, c.ends_on, c.reason, null);
    perform public._recompute_expiry(new.id);
    perform public._audit('membership_paused', 'membership', new.id::text,
      jsonb_build_object('starts_on', v_day, 'ends_on', c.ends_on, 'reason', c.reason, 'closure_id', c.id, 'automatic', true));
  exception when others then
    -- Never block a purchase over this: the owner can still pause it by hand.
    raise warning 'closure auto-pause failed for membership %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public._closure_auto_pause() from public, anon, authenticated;

drop trigger if exists memberships_closure_auto_pause on public.memberships;
create trigger memberships_closure_auto_pause after insert or update of activated_at on public.memberships
  for each row execute function public._closure_auto_pause();
