-- Safe, repeatable trainer-profile migration. Run after supabase-schema.sql.
-- Adds the fields the Trainers page and the trainer Edit Profile page need.
-- Preserves existing rows.
--
-- How the website maps to the database:
--   Trainer name            -> tbl_employee.firstname / lastname
--   Trainer photo           -> tbl_employee.profile_image_url (file lives in the profile-images bucket)
--   Class tags on the card  -> tbl_trainer.specialties   (text[] of: yoga, zumba, taekwondo, muaythai, boxing, gym)
--   Phone / age / sex / address / birthdate / height / weight -> tbl_employee
--   Email                   -> tbl_user.email (kept in sync with Supabase Auth)

alter table public.tbl_employee
  add column if not exists height_feet smallint,
  add column if not exists height_inches smallint,
  add column if not exists weight_kg numeric(5,2),
  add column if not exists birthdate date,
  add column if not exists profile_image_url text;

-- "Street, Barangay, City" does not fit in 50 characters.
alter table public.tbl_employee alter column address type varchar(150);

alter table public.tbl_trainer
  add column if not exists specialties text[] not null default '{}';

-- Copy the old single specialty into the new list (only where the list is still empty).
update public.tbl_trainer
set specialties = array[lower(replace(specialty, ' ', ''))]
where specialty is not null and specialties = '{}';

-- A trainer can edit their own employee row (admins and owners already can edit any).
-- Specialties live on tbl_trainer, which only Owner/Admin can change.
drop policy if exists "employee update own" on public.tbl_employee;
create policy "employee update own" on public.tbl_employee
  for update to authenticated
  using (userid = public.current_user_id())
  with check (userid = public.current_user_id());

-- Public view for the member Trainers page. Exposes only name, photo and specialties:
-- no address, phone, age or other private employee details.
create or replace view public.vw_trainer_public as
  select t.trainerid, e.firstname, e.lastname, t.specialty,
         t.specialties, e.profile_image_url as photo_url
  from public.tbl_trainer t
  join public.tbl_employee e on e.employeeid = t.employeeid;

grant select on public.vw_trainer_public to anon, authenticated;


-- ---------------------------------------------------------------------
-- Trainer Management (Owner / Admin pages): bio, rating, usual working days and shift.
-- ---------------------------------------------------------------------
alter table public.tbl_trainer
  add column if not exists bio text,
  add column if not exists rating smallint not null default 0,
  add column if not exists work_days smallint[] not null default '{1,2,3,4,5}',
  add column if not exists shift_start time not null default '09:00',
  add column if not exists shift_end time not null default '17:00';

-- work_days: 0 = Sunday ... 6 = Saturday.  rating: 0 to 5 stars (only the owner can change it).
alter table public.tbl_trainer drop constraint if exists tbl_trainer_rating_check;
alter table public.tbl_trainer
  add constraint tbl_trainer_rating_check check (rating between 0 and 5);

-- Deleting a trainer also removes their availability rows.
-- (A trainer who is assigned to scheduled classes still can't be deleted: the site explains why.)
alter table public.tbl_traineravailability drop constraint if exists tbl_traineravailability_trainerid_fkey;
alter table public.tbl_traineravailability
  add constraint tbl_traineravailability_trainerid_fkey
  foreign key (trainerid) references public.tbl_trainer(trainerid) on delete cascade;

-- Owner/Admin can upload trainer photos into the trainers/ folder of the profile-images bucket.
drop policy if exists "profile photos admin insert" on storage.objects;
create policy "profile photos admin insert" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'profile-images' and public.is_admin() and (storage.foldername(name))[1] = 'trainers'
  );

drop policy if exists "profile photos admin update" on storage.objects;
create policy "profile photos admin update" on storage.objects
  for update to authenticated
  using (bucket_id = 'profile-images' and public.is_admin() and (storage.foldername(name))[1] = 'trainers')
  with check (bucket_id = 'profile-images' and public.is_admin() and (storage.foldername(name))[1] = 'trainers');

drop policy if exists "profile photos admin delete" on storage.objects;
create policy "profile photos admin delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'profile-images' and public.is_admin() and (storage.foldername(name))[1] = 'trainers'
  );


-- ---------------------------------------------------------------------
-- Member Trainers page: show bio, rating, shift and working days when the arrow is opened.
-- The new columns are added at the END of the view, so this works on the existing view.
-- Still no email, phone, address or age.
-- ---------------------------------------------------------------------
create or replace view public.vw_trainer_public as
  select t.trainerid, e.firstname, e.lastname, t.specialty,
         t.specialties, e.profile_image_url as photo_url,
         t.bio, t.rating, t.work_days, t.shift_start, t.shift_end
  from public.tbl_trainer t
  join public.tbl_employee e on e.employeeid = t.employeeid;

grant select on public.vw_trainer_public to anon, authenticated;
