-- Fitbook / GTG Fitness - Persistent Attendance QR (one QR for the whole visit)
--
-- WHAT CHANGES
--   Before: the QR code was deleted the moment the front desk scanned it (check-in), and
--           it expired after 5 minutes.
--   Now:    the member/trainer generates ONE QR. It is NOT deleted on check-in and never
--           expires. The same QR is the day's scanner: the first scan = check IN, the next
--           scan = check OUT, and only the check-out deletes the code.
--
-- WHY IT IS DONE THIS WAY
--   * The check-in/out decision comes from the attendance table (is there an open row with
--     no timeout?), so the code does not need to be thrown away to know the state.
--   * Deleting on check-out makes a used QR worthless afterwards, so it cannot be reused
--     or shared; the next visit needs a freshly generated code.
--   * Each person has one active code at a time: generating a new one replaces the old one.
--   * The member's QR card polls attendance_code_active(); it keeps showing the code while
--     checked in, and resets to "Generate QR" once the code is deleted at check-out.
--
-- HOW TO RUN
--   Run ONCE in the Supabase SQL editor, AFTER supabase-attendance-codes.sql and
--   supabase-trainer-attendance-codes.sql. No front-end change is needed.
--   (Safe to re-run: every function is "create or replace".)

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
    values(p_code,v_member,v_employee,'infinity');   -- never expires; deleted after check-out
end;
$$;

-- Same as before, except the code is deleted only on check-out (not on check-in).
create or replace function public.redeem_attendance_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_member integer; v_employee integer; v_open integer;
  v_name text; v_action text; v_day date := (now() at time zone 'Asia/Manila')::date;
  v_time time := (now() at time zone 'Asia/Manila')::time;
begin
  if not exists (select 1 from public.tbl_user u join public.tbl_usertype t using(usertypeid)
    where u.authid = auth.uid() and lower(t.typename) in ('owner','admin')) then
    raise exception 'Owner or admin account required';
  end if;
  select c.memberid,c.employeeid into v_member,v_employee from public.gtg_attendance_code c
    where c.code = upper(btrim(p_code)) and c.expires_at > now() for update;
  if v_member is null and v_employee is null then raise exception 'Code not found or expired'; end if;
  if v_employee is not null then
    select concat_ws(' ',e.firstname,e.lastname) into v_name
      from public.tbl_employee e where e.employeeid = v_employee;
    select employeeattendanceid into v_open from public.tbl_employeeattendance
      where employeeid = v_employee and attendancedate = v_day and timeout is null
      order by timein desc limit 1 for update;
    if v_open is null then
      insert into public.tbl_employeeattendance(employeeid,scancode,attendancedate,timein,status)
        values(v_employee,left(p_code,50),v_day,v_time,'Present');
      v_action := 'in';
    else
      update public.tbl_employeeattendance set timeout = v_time,status = 'Completed'
        where employeeattendanceid = v_open;
      v_action := 'out';
    end if;
  else
    select concat_ws(' ',m.firstname,m.lastname) into v_name from public.tbl_member m where m.memberid = v_member;
    select memberattendanceid into v_open from public.tbl_memberattendance
      where memberid = v_member and timeout is null order by timein desc limit 1 for update;
    if v_open is null then
      insert into public.tbl_memberattendance(memberid,timein,status,scancode)
        values(v_member,now(),'Present',left(p_code,50));
      v_action := 'in';
    else
      update public.tbl_memberattendance set timeout = now(),status = 'Completed'
        where memberattendanceid = v_open;
      v_action := 'out';
    end if;
  end if;
  -- The same QR is used for IN and OUT: keep it after check-in, delete it only after check-out.
  if v_action = 'out' then
    delete from public.gtg_attendance_code where code = upper(btrim(p_code));
  end if;
  return jsonb_build_object('name',v_name,'action',v_action,
    'role',case when v_employee is not null then 'trainer' else 'member' end);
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

revoke all on function public.issue_attendance_code(text), public.redeem_attendance_code(text), public.attendance_code_active(text) from public, anon;
grant execute on function public.issue_attendance_code(text), public.redeem_attendance_code(text), public.attendance_code_active(text) to authenticated;

-- Codes that are still waiting right now stop expiring too.
update public.gtg_attendance_code set expires_at = 'infinity' where expires_at > now();
