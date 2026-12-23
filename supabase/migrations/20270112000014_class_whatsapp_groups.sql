-- WhatsApp groups for classes. Each instructor can add one group link per style they teach.
-- The links are shown on the class pages to signed-in adult members only (not to visitors or teens),
-- so the invite links aren't public on the website.

create table if not exists public.class_whatsapp_groups (
  instructor_id uuid not null references public.instructors(id) on delete cascade,
  style_id uuid not null references public.dance_styles(id) on delete cascade,
  url text not null check (url ~ '^https://chat\.whatsapp\.com/[A-Za-z0-9]{10,40}$'),
  updated_at timestamptz not null default now(),
  primary key (instructor_id, style_id)
);
alter table public.class_whatsapp_groups enable row level security;
create policy class_whatsapp_groups_admin on public.class_whatsapp_groups
  for all using (public.is_admin()) with check (public.is_admin());

-- Instructor: my group links, one per style I teach.
create or replace function public.my_whatsapp_groups()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('style_id', g.style_id, 'url', g.url)), '[]'::jsonb)
  from public.class_whatsapp_groups g where g.instructor_id = public._my_instructor_id();
$$;

-- Instructor: save (or clear, with an empty link) the group link for a style I teach.
create or replace function public.save_my_whatsapp_group(p_style_id uuid, p_url text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := public._my_instructor_id();
  v_url text := regexp_replace(btrim(coalesce(p_url, '')), '[?#].*$', '');
begin
  if v_id is null then perform public._fail('not_instructor'); end if;
  if not public._teaches_style(v_id, p_style_id) then perform public._fail('not_your_class'); end if;
  if v_url = '' then
    delete from public.class_whatsapp_groups where instructor_id = v_id and style_id = p_style_id;
    return;
  end if;
  if v_url !~ '^https://chat\.whatsapp\.com/[A-Za-z0-9]{10,40}$' then perform public._fail('invalid_whatsapp_link'); end if;
  insert into public.class_whatsapp_groups (instructor_id, style_id, url) values (v_id, p_style_id, v_url)
  on conflict (instructor_id, style_id) do update set url = excluded.url, updated_at = now();
end;
$$;

-- Class page: the WhatsApp groups for a style, for signed-in adults only.
create or replace function public.class_whatsapp_groups(p_slug text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when auth.uid() is null or public.is_managed_teen(auth.uid()) then '[]'::jsonb
    else coalesce((
      select jsonb_agg(jsonb_build_object('instructor', split_part(i.full_name, ' ', 1), 'url', g.url) order by i.full_name)
      from public.class_whatsapp_groups g
      join public.dance_styles s on s.id = g.style_id and s.slug = p_slug
      join public.instructors i on i.id = g.instructor_id and i.is_active), '[]'::jsonb)
  end;
$$;

revoke all on function public.my_whatsapp_groups() from public, anon;
revoke all on function public.save_my_whatsapp_group(uuid, text) from public, anon;
revoke all on function public.class_whatsapp_groups(text) from public, anon;
grant execute on function public.my_whatsapp_groups() to authenticated;
grant execute on function public.save_my_whatsapp_group(uuid, text) to authenticated;
grant execute on function public.class_whatsapp_groups(text) to authenticated;
