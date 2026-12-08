-- Run this ONE snippet in the Supabase SQL Editor (safe to run more than once).
-- It lets the member Trainers page show bio, rating, shift and working days.
-- No email, phone, address or age is exposed.
create or replace view public.vw_trainer_public as
  select t.trainerid, e.firstname, e.lastname, t.specialty,
         t.specialties, e.profile_image_url as photo_url,
         t.bio, t.rating, t.work_days, t.shift_start, t.shift_end
  from public.tbl_trainer t
  join public.tbl_employee e on e.employeeid = t.employeeid;

grant select on public.vw_trainer_public to anon, authenticated;
