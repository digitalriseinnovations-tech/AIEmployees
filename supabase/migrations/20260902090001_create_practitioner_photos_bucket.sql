-- T-013: practitioner photo storage.
--
-- Public-read bucket ONLY because practitioner photos are intentionally
-- public marketing/profile assets, the same trust class as the
-- already-public businesses.logo_url (T-009) -- nothing sensitive (email,
-- phone, linked_user_id, internal notes, credential documents) is ever
-- stored here; the application layer (lib/appointments/actions/
-- resources-internal.ts) only ever writes real image files to this
-- bucket, never arbitrary data.
--
-- Path convention enforced by policy, not just convention:
-- {businessId}/{resourceId}/{uuid}.{ext} -- storage.foldername(name)[1] is
-- the businessId segment, checked against is_business_member() (the same
-- function every other tenant-scoped table already uses), so a clinic can
-- only write into its own folder. The resourceId segment is not
-- independently re-verified at the storage layer: the actual
-- resources.photo_url write is separately authorized (existing resources
-- RLS + upsertResourceInternal's own role check), so the only thing that
-- matters here is that a business can never write into another business's
-- folder.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'practitioner-photos',
  'practitioner-photos',
  true,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

-- Public read: needed for <img> tags on the public booking page to load
-- without authentication, the same as any other public marketing asset.
create policy "practitioner_photos_public_read"
  on storage.objects for select
  to public
  using (bucket_id = 'practitioner-photos');

-- Write access: authenticated owner/admins only, and only into their own
-- business's folder (first path segment). No anon/public write of any kind.
create policy "practitioner_photos_owner_admin_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'practitioner-photos'
    and public.is_business_member(
      (storage.foldername(name))[1]::uuid,
      array['active'],
      array['owner', 'admin']
    )
  );

create policy "practitioner_photos_owner_admin_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'practitioner-photos'
    and public.is_business_member(
      (storage.foldername(name))[1]::uuid,
      array['active'],
      array['owner', 'admin']
    )
  )
  with check (
    bucket_id = 'practitioner-photos'
    and public.is_business_member(
      (storage.foldername(name))[1]::uuid,
      array['active'],
      array['owner', 'admin']
    )
  );

create policy "practitioner_photos_owner_admin_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'practitioner-photos'
    and public.is_business_member(
      (storage.foldername(name))[1]::uuid,
      array['active'],
      array['owner', 'admin']
    )
  );
