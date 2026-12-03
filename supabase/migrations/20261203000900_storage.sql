-- NAILFLOW · 0009 · Storage buckets and object policies.
-- Path conventions (first folder = tenant / owner, enforced by policies):
--   public-media : businesses/<business_id>/...   | users/<user_id>/...      (public read: avatars, covers, service photos)
--   visit-photos : <business_id>/<client_id>/<file>                            (private; signed URLs)
--   receipts     : <business_id>/<file>                                        (private; owner/admin)
--   exports      : <user_id>/<file>                                            (private; written by Edge Functions)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('public-media', 'public-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('visit-photos', 'visit-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('receipts', 'receipts', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']),
  ('exports', 'exports', false, 52428800, null)
on conflict (id) do nothing;

create or replace function app.try_uuid(p text) returns uuid
language plpgsql immutable as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;
grant execute on function app.try_uuid(text) to authenticated, service_role;

-- public-media
create policy "public-media read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'public-media');
create policy "public-media write business" on storage.objects for insert to authenticated with check (
  bucket_id = 'public-media'
  and (
    ((storage.foldername(name))[1] = 'businesses'
      and app.can_write(app.try_uuid((storage.foldername(name))[2]), array['owner', 'admin']::public.business_role[]))
    or ((storage.foldername(name))[1] = 'users' and app.try_uuid((storage.foldername(name))[2]) = auth.uid())
  )
);
create policy "public-media modify" on storage.objects for update to authenticated using (
  bucket_id = 'public-media'
  and (
    ((storage.foldername(name))[1] = 'businesses'
      and app.is_member(app.try_uuid((storage.foldername(name))[2]), array['owner', 'admin']::public.business_role[]))
    or ((storage.foldername(name))[1] = 'users' and app.try_uuid((storage.foldername(name))[2]) = auth.uid())
  )
);
create policy "public-media delete" on storage.objects for delete to authenticated using (
  bucket_id = 'public-media'
  and (
    ((storage.foldername(name))[1] = 'businesses'
      and app.is_member(app.try_uuid((storage.foldername(name))[2]), array['owner', 'admin']::public.business_role[]))
    or ((storage.foldername(name))[1] = 'users' and app.try_uuid((storage.foldername(name))[2]) = auth.uid())
  )
);

-- visit-photos
create or replace function app.client_can_see_photo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.visit_photos p
                 where p.storage_path = p_name and p.is_shared_with_client and app.is_my_client(p.client_id))
$$;
grant execute on function app.client_can_see_photo(text) to authenticated;

create policy "visit-photos read" on storage.objects for select to authenticated using (
  bucket_id = 'visit-photos'
  and (app.is_member(app.try_uuid((storage.foldername(name))[1])) or app.client_can_see_photo(name))
);
create policy "visit-photos write" on storage.objects for insert to authenticated with check (
  bucket_id = 'visit-photos'
  and app.can_write(app.try_uuid((storage.foldername(name))[1]))
  and exists (select 1 from public.clients c
              where c.id = app.try_uuid((storage.foldername(name))[2])
                and c.business_id = app.try_uuid((storage.foldername(name))[1]))
);
create policy "visit-photos delete" on storage.objects for delete to authenticated using (
  bucket_id = 'visit-photos' and app.is_member(app.try_uuid((storage.foldername(name))[1]))
);

-- receipts
create policy "receipts read" on storage.objects for select to authenticated using (
  bucket_id = 'receipts' and app.is_member(app.try_uuid((storage.foldername(name))[1]), array['owner', 'admin']::public.business_role[])
);
create policy "receipts write" on storage.objects for insert to authenticated with check (
  bucket_id = 'receipts' and app.can_write(app.try_uuid((storage.foldername(name))[1]), array['owner', 'admin']::public.business_role[])
);
create policy "receipts delete" on storage.objects for delete to authenticated using (
  bucket_id = 'receipts' and app.is_member(app.try_uuid((storage.foldername(name))[1]), array['owner', 'admin']::public.business_role[])
);

-- exports (read own only; written by service role)
create policy "exports read own" on storage.objects for select to authenticated using (
  bucket_id = 'exports' and app.try_uuid((storage.foldername(name))[1]) = auth.uid()
);
