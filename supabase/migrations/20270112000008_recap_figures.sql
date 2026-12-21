-- Top 10 collectible figures for the year recap (made from members' photos, so private):
-- <user_id>/figure.webp, readable only by that member and admins. Staff upload them with the service key.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recap-figures', 'recap-figures', false, 5242880, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

drop policy if exists recap_figures_owner_select on storage.objects;
create policy recap_figures_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'recap-figures' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
