-- Commission channel for employees: every trainer's upcoming booking requests (view only).
-- Run AFTER supabase-session-review.sql. Safe to run more than once.
begin;

create or replace function public.staff_session_requests()
returns table(booking_id int, session_day date, starts time, member_name text, class_name text,
  session_type text, difficulty text, status text, trainer_name text)
language sql stable security definer set search_path=public,pg_temp as $$
  select s.bookingid,s.day,s.starts,
    coalesce(nullif(trim(concat_ws(' ',m.firstname,m.lastname)),''),'Member #'||m.memberid),
    p.item_name,s.session_type,s.difficulty,s.trainer_status,s.trainer
  from public.package_session s
  join public.tbl_member m on m.memberid=s.memberid
  join public.tbl_payment p on p.bookingid=s.bookingid
  where public.is_admin() and s.active and lower(p.paymentstatus)<>'rejected'
    and s.day>=(now() at time zone 'Asia/Manila')::date
  order by s.day,s.starts;
$$;

revoke all on function public.staff_session_requests() from public,anon;
grant execute on function public.staff_session_requests() to authenticated;

notify pgrst,'reload schema';
commit;
