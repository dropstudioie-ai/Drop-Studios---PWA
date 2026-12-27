-- Guest workshops go on sale weeks ahead, but the 3-week booking window was also applied to
-- ticketed (special) sessions when the app asked what a member could do. The booking sheet then
-- said "Tickets aren't on sale online, contact the studio", even though buying a ticket itself
-- has never checked the window. Tickets now ignore the window; regular classes keep it.
create or replace function public._session_issue(s public.class_sessions, p_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  cfg public.app_settings := public._settings();
begin
  if s.status = 'cancelled' then return 'session_cancelled'; end if;
  if s.starts_at <= now() then return 'session_started'; end if;
  if not s.is_special and s.starts_at > now() + make_interval(days => cfg.booking_window_days) then
    return 'outside_booking_window';
  end if;
  if p_user_id is not null and exists (
    select 1 from public.bookings
    where user_id = p_user_id and session_id = s.id and status in ('booked', 'attended', 'no_show', 'pending_payment')
  ) then return 'already_booked'; end if;
  if s.booked_count >= s.capacity then return 'session_full'; end if;
  return null;
end;
$$;
