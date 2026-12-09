-- Start with an empty class calendar. Run once in the Supabase SQL Editor.
-- Classes that members already booked or attended are kept.
begin;
delete from public.booking_timetable;   -- the preset classes that repeat every day
delete from public.tbl_schedule s
 where not exists (select 1 from public.tbl_booking b where b.scheduleid = s.scheduleid)
   and not exists (select 1 from public.tbl_memberattendance a where a.scheduleid = s.scheduleid);
commit;
