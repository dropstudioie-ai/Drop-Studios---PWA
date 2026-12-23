-- Year-end videos made for each instructor (thank-you video, shareable "My year at Drop" video, avatar).
-- Shown to the instructor on their Teach page in the app until the end of January.
-- Rows are added by the studio; files live in the public assistant-media bucket under hashed names.

create table if not exists public.teacher_recaps (
  instructor_id uuid not null references public.instructors(id) on delete cascade,
  year int not null,
  kind text not null check (kind in ('share', 'thanks', 'avatar')),
  path text not null,
  created_at timestamptz not null default now(),
  primary key (instructor_id, year, kind)
);
alter table public.teacher_recaps enable row level security;
create policy teacher_recaps_admin on public.teacher_recaps
  for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.my_teacher_recaps()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('year', r.year, 'kind', r.kind, 'path', r.path) order by r.year desc, r.kind), '[]'::jsonb)
  from public.teacher_recaps r
  where r.instructor_id = public._my_instructor_id()
    and now() < make_date(r.year + 1, 2, 1);
$$;
revoke all on function public.my_teacher_recaps() from public, anon;
grant execute on function public.my_teacher_recaps() to authenticated;
