-- Run ONCE in the Supabase SQL editor (after supabase-attendance-codes.sql and
-- supabase-trainer-attendance-codes.sql).
-- Attendance QR codes no longer expire after 5 minutes. A code stays valid until an
-- Owner/Admin scans it; redeem_attendance_code already deletes it at that moment.
-- Each member/trainer has only one code: generating a new one replaces the old one.

create or replace function public.issue_attendance_code(p_code text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_member integer; v_employee integer; v_role text;
begin
  select lower(t.typename), m.memberid, e.employeeid into v_role, v_member, v_employee
  from public.tbl_user u
  join public.tbl_usertype t on t.usertypeid = u.usertypeid
  left join public.tbl_member m on m.userid = u.userid
  left join public.tbl_employee e on e.userid = u.userid
  where u.authid = auth.uid();
  if v_role = 'member' and v_member is not null then v_employee := null;
  elsif v_role = 'trainer' and v_employee is not null and
    exists (select 1 from public.tbl_trainer where employeeid = v_employee) then v_member := null;
  else raise exception 'Linked member or trainer account required'; end if;
  if p_code !~ '^[A-HJ-NP-Z2-9]{6}$' then raise exception 'Invalid attendance code'; end if;
  delete from public.gtg_attendance_code
    where memberid = v_member or employeeid = v_employee or expires_at < now();
  insert into public.gtg_attendance_code(code,memberid,employeeid,expires_at)
    values(p_code,v_member,v_employee,'infinity');   -- never expires; deleted when scanned
end;
$$;

-- Lets the QR card ask "is my code still waiting to be scanned?" (false = it was scanned/deleted).
create or replace function public.attendance_code_active(p_code text)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.gtg_attendance_code c
    left join public.tbl_member m on m.memberid = c.memberid
    left join public.tbl_employee e on e.employeeid = c.employeeid
    join public.tbl_user u on u.userid = coalesce(m.userid, e.userid)
    where c.code = upper(btrim(p_code)) and u.authid = auth.uid() and c.expires_at > now()
  );
$$;

revoke all on function public.issue_attendance_code(text), public.attendance_code_active(text) from public, anon;
grant execute on function public.issue_attendance_code(text), public.attendance_code_active(text) to authenticated;

-- Codes that are still waiting right now stop expiring too.
update public.gtg_attendance_code set expires_at = 'infinity' where expires_at > now();
