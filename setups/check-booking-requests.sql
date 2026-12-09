-- Diagnostic only: reads data, changes nothing. Safe to run any time.
-- Paste into Supabase > SQL Editor > New query > Run, then send a screenshot of the result.
select 'booked sessions' as section,
  coalesce(jsonb_agg(jsonb_build_object(
    'booking', s.bookingid, 'member', s.memberid, 'day', s.day, 'time', s.starts,
    'trainer', s.trainer, 'trainer_status', s.trainer_status, 'active', s.active,
    'payment', p.paymentstatus, 'kind', p.item_kind) order by s.day desc), '[]'::jsonb) as data
from public.package_session s
left join public.tbl_payment p on p.bookingid = s.bookingid
union all
select 'trainers',
  coalesce(jsonb_agg(jsonb_build_object(
    'trainer_id', t.trainerid, 'first_name', e.firstname, 'specialties', t.specialties)), '[]'::jsonb)
from public.tbl_trainer t
join public.tbl_employee e on e.employeeid = t.employeeid;
