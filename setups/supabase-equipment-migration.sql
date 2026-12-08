-- Safe, repeatable equipment migration. Run after supabase-schema.sql.
-- Adds the fields the Equipment pages need and preserves existing rows.
--
-- How the website maps to tbl_equipment:
--   Name on card        -> equipmentname
--   Status pill         -> status       ('good' | 'repair' | 'out')
--   Category chip       -> category     (added here)
--   Units in the gym    -> quantity
--   Rental price        -> price        (added here)
--   Photo               -> image_url    (added here, file lives in the equipment-images bucket)
--   "How to use" text   -> description

alter table public.tbl_equipment
  add column if not exists category  varchar(50),
  add column if not exists price     numeric(10,2) not null default 0,
  add column if not exists image_url text;

-- Keep status values consistent with what the site sends.
alter table public.tbl_equipment drop constraint if exists tbl_equipment_status_check;
alter table public.tbl_equipment
  add constraint tbl_equipment_status_check
  check (status is null or status in ('good', 'repair', 'out'));

-- Equipment photos: anyone can view, only Owner/Admin can upload, replace or delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('equipment-images', 'equipment-images', true, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "equipment photos public read" on storage.objects;
create policy "equipment photos public read" on storage.objects
  for select to public using (bucket_id = 'equipment-images');

drop policy if exists "equipment photos admin insert" on storage.objects;
create policy "equipment photos admin insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'equipment-images' and public.is_admin());

drop policy if exists "equipment photos admin update" on storage.objects;
create policy "equipment photos admin update" on storage.objects
  for update to authenticated
  using (bucket_id = 'equipment-images' and public.is_admin())
  with check (bucket_id = 'equipment-images' and public.is_admin());

drop policy if exists "equipment photos admin delete" on storage.objects;
create policy "equipment photos admin delete" on storage.objects
  for delete to authenticated using (bucket_id = 'equipment-images' and public.is_admin());

-- Row policies for tbl_equipment already exist in supabase-schema.sql:
--   "equipment read"  -> everyone can read
--   "equipment admin" -> only Owner/Admin can insert, update, delete
