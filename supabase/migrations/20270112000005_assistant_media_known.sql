-- Lets the video-frames service on the website check that a video URL is one Thamires
-- actually received (someone tagged Drop in it in the last two days), so it can't be
-- used to process arbitrary videos. Returns only true/false.
create or replace function public.assistant_media_known(p_url text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from assistant_mentions
    where media_url = p_url and received_at > now() - interval '2 days'
  );
$$;

revoke all on function public.assistant_media_known(text) from public;
grant execute on function public.assistant_media_known(text) to anon, authenticated;
