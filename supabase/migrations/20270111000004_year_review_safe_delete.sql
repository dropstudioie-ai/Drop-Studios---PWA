-- The live API (safeupdate) refuses a DELETE without a WHERE clause, which broke "Your Drop 2026".
-- One member's year (their own; admins can look at anyone's).
create or replace function public.my_year_review(p_year int default 2026, p_user_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := coalesce(p_user_id, auth.uid());
  v_em text; v_name text;
  v_total int; v_dancers int; v_studio int; v_more int;
  r jsonb;
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  if p_user_id is not null and p_user_id <> auth.uid() and not public.is_admin() then perform public._fail('forbidden'); end if;
  select lower(email), full_name into v_em, v_name from public.profiles where id = v_uid;
  if v_em is null then perform public._fail('user_not_found'); end if;

  create temp table if not exists _yr (em text, d date, style text, instructor text) on commit drop;
  delete from _yr where true; -- the API refuses a DELETE with no WHERE
  insert into _yr select * from public._year_classes(p_year);

  select count(*) into v_total from _yr where em = v_em;
  select count(distinct em), count(*) into v_dancers, v_studio from _yr;
  select count(*) into v_more from (select em from _yr group by em having count(*) > v_total) t;

  select jsonb_build_object(
    'year', p_year,
    'first_name', split_part(coalesce(v_name, ''), ' ', 1),
    'classes', v_total,
    'top_percent', case when v_total > 0 then ceil(100.0 * (v_more + 1) / greatest(v_dancers, 1))::int end,
    'studio_classes', v_studio,
    'studio_dancers', v_dancers,
    'styles', coalesce((select jsonb_agg(jsonb_build_object('style', style, 'classes', n, 'slug', (select slug from public.dance_styles where name = t.style limit 1)) order by n desc, style)
                        from (select style, count(*) n from _yr where em = v_em group by style) t), '[]'),
    'instructor', (select jsonb_build_object('name', instructor, 'classes', n, 'photo_url', (select photo_url from public.instructors where full_name = t.instructor limit 1))
                   from (select instructor, count(*) n from _yr where em = v_em and instructor <> '' group by instructor order by n desc, instructor limit 1) t),
    'first_class', (select jsonb_build_object('date', d, 'style', style) from _yr where em = v_em order by d, style limit 1),
    'busiest_month', (select jsonb_build_object('month', m, 'classes', n)
                      from (select extract(month from d)::int m, count(*) n from _yr where em = v_em group by 1 order by n desc, m limit 1) t),
    'favourite_day', (select to_char(d, 'FMDay') from _yr where em = v_em group by to_char(d, 'FMDay') order by count(*) desc, min(d) limit 1),
    'longest_streak_weeks', (select coalesce(max(n), 0) from (
        select count(*) n from (
          select w, w - (row_number() over (order by w))::int * 7 grp
          from (select distinct date_trunc('week', d)::date w from _yr where em = v_em) wk
        ) g group by grp) s)
  ) into r;
  return r;
end;
$$;
revoke all on function public.my_year_review(int, uuid) from public, anon;
grant execute on function public.my_year_review(int, uuid) to authenticated;
