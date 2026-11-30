-- Glofox details from later exports: classes left, when they expire, and booking history.
alter table public.old_app_members add column if not exists credits_remaining int;
alter table public.old_app_members add column if not exists credits_expire_on date;
alter table public.old_app_members add column if not exists total_bookings int;
alter table public.old_app_members add column if not exists last_booking_at timestamp;
alter table public.old_app_members add column if not exists email_consent boolean;
alter table public.old_app_members add column if not exists details_updated_on date;
