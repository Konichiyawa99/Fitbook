-- Run this ONE snippet in the Supabase SQL Editor (safe to run more than once).
-- It lets the member Trainers page show bio, rating, shift, working days, email and phone.
-- Address and age are NOT exposed. Email and phone are only visible to signed-in users
-- (anon is revoked, so logged-out visitors cannot read them).
drop view if exists public.vw_trainer_public;
create view public.vw_trainer_public as
  select t.trainerid, e.firstname, e.lastname, t.specialty,
         t.specialties, e.profile_image_url as photo_url,
         t.bio, t.rating, t.work_days, t.shift_start, t.shift_end,
         u.email as email, e.phonenumber as phone
  from public.tbl_trainer t
  join public.tbl_employee e on e.employeeid = t.employeeid
  left join public.tbl_user u on u.userid = e.userid;

revoke all on public.vw_trainer_public from anon;
grant select on public.vw_trainer_public to authenticated;
