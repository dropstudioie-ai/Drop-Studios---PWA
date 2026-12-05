-- Cartoon avatars for "Your Drop 2026": Claude looks at a member's profile photo
-- once and picks cartoon features (skin tone, hair, glasses…); the app draws the
-- character from them. Saved with the photo it came from, so a new photo makes a new one.
create table if not exists public.cartoon_avatars (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  avatar_path text not null,
  traits jsonb,            -- null when no single face could be seen in the photo
  created_at timestamptz not null default now()
);
alter table public.cartoon_avatars enable row level security;
revoke all on public.cartoon_avatars from anon, authenticated;
grant select on public.cartoon_avatars to authenticated;
drop policy if exists cartoon_avatars_read on public.cartoon_avatars;
create policy cartoon_avatars_read on public.cartoon_avatars for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
-- Only the year-avatar function (service role) writes.
