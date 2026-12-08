-- Run once in the Supabase SQL editor before adding employee logins.
-- A new Auth signup first creates a Member user via the existing trigger.
-- This owner-only function converts that signup into a staff account atomically.
create or replace function public.register_employee_account(
  p_auth_id uuid, p_email text, p_role text, p_first text, p_last text,
  p_phone text default null, p_address text default null,
  p_shift_start time default null, p_shift_end time default null
) returns integer
language plpgsql security definer set search_path = public, auth
as $$
declare
  v_user_id integer;
  v_employee_id integer;
  v_role_id integer;
begin
  if not exists (
    select 1 from public.tbl_user u
    join public.tbl_usertype t on t.usertypeid = u.usertypeid
    where u.authid = auth.uid() and lower(t.typename) = 'owner'
  ) then raise exception 'Owner access required'; end if;

  if lower(p_role) not in ('admin', 'trainer') then
    raise exception 'Only Admin and Trainer accounts can be registered here';
  end if;
  if not exists (select 1 from auth.users a where a.id = p_auth_id and lower(a.email) = lower(p_email)) then
    raise exception 'The new login does not match the supplied email';
  end if;
  select usertypeid into v_role_id from public.tbl_usertype where lower(typename) = lower(p_role) limit 1;
  if v_role_id is null then raise exception 'The staff role is missing from tbl_usertype'; end if;

  update public.tbl_user set usertypeid = v_role_id,
    username = btrim(p_first || ' ' || p_last), email = p_email
  where authid = p_auth_id returning userid into v_user_id;
  if v_user_id is null then raise exception 'The new login has no tbl_user row'; end if;
  if exists (select 1 from public.tbl_employee where userid = v_user_id) then
    raise exception 'This login already belongs to an employee';
  end if;

  delete from public.tbl_member where userid = v_user_id;
  insert into public.tbl_employee (userid, firstname, lastname, phonenumber, address)
  values (v_user_id, p_first, p_last, nullif(p_phone, ''), nullif(p_address, ''))
  returning employeeid into v_employee_id;

  if lower(p_role) = 'trainer' then
    insert into public.tbl_trainer (employeeid, shift_start, shift_end)
    values (v_employee_id, coalesce(p_shift_start, '09:00'), coalesce(p_shift_end, '17:00'));
  else
    insert into public.tbl_admin (employeeid, role) values (v_employee_id, 'Admin');
  end if;
  return v_employee_id;
end;
$$;

revoke all on function public.register_employee_account(uuid,text,text,text,text,text,text,time,time) from public, anon;
grant execute on function public.register_employee_account(uuid,text,text,text,text,text,text,time,time) to authenticated;

-- Change an existing staff account between Admin and Trainer in one transaction.
create or replace function public.change_employee_role(p_employee_id integer, p_role text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_user_id integer;
  v_role_id integer;
begin
  if not exists (
    select 1 from public.tbl_user u
    join public.tbl_usertype t on t.usertypeid = u.usertypeid
    where u.authid = auth.uid() and lower(t.typename) = 'owner'
  ) then raise exception 'Owner access required'; end if;
  if lower(p_role) not in ('admin', 'trainer') then raise exception 'Invalid staff role'; end if;
  select userid into v_user_id from public.tbl_employee where employeeid = p_employee_id;
  if v_user_id is null then raise exception 'Employee not found'; end if;
  select usertypeid into v_role_id from public.tbl_usertype where lower(typename) = lower(p_role) limit 1;
  if v_role_id is null then raise exception 'Staff role is missing'; end if;

  if lower(p_role) = 'trainer' then
    delete from public.tbl_admin where employeeid = p_employee_id;
    if not exists (select 1 from public.tbl_trainer where employeeid = p_employee_id) then
      insert into public.tbl_trainer (employeeid) values (p_employee_id);
    end if;
  else
    delete from public.tbl_trainer where employeeid = p_employee_id;
    if not exists (select 1 from public.tbl_admin where employeeid = p_employee_id) then
      insert into public.tbl_admin (employeeid, role) values (p_employee_id, 'Admin');
    end if;
  end if;
  update public.tbl_user set usertypeid = v_role_id where userid = v_user_id;
end;
$$;
revoke all on function public.change_employee_role(integer,text) from public, anon;
grant execute on function public.change_employee_role(integer,text) to authenticated;
