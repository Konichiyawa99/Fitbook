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
