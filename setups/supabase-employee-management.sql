-- Employee Management (owner pages). Safe to run more than once.
-- Run AFTER supabase-schema.sql and supabase-employee-registration.sql.
--
-- What the website reads/writes:
--   Name, phone, photo, address          -> tbl_employee (existing columns)
--   Position                             -> Trainer if a tbl_trainer row exists, Admin if a tbl_admin row exists,
--                                           otherwise tbl_employee.position (e.g. 'Front Desk')
--   Status, bio, shift, working days,
--   date hired                           -> new tbl_employee columns below
--   Login email                          -> tbl_user.email
--   Personal attendance log              -> tbl_employeeattendance (filtered by employeeid)

alter table public.tbl_employee
  add column if not exists position    varchar(30) not null default 'Front Desk',
  add column if not exists status      varchar(20) not null default 'Active',
  add column if not exists bio         text,
  add column if not exists shift_start time,
  add column if not exists shift_end   time,
  add column if not exists work_days   smallint[] not null default '{1,2,3,4,5}',
  add column if not exists hire_date   date default current_date;

alter table public.tbl_employee drop constraint if exists tbl_employee_status_check;
alter table public.tbl_employee add constraint tbl_employee_status_check
  check (status in ('Active', 'On leave', 'Inactive'));

-- Make the stored position match the role rows that already exist.
update public.tbl_employee e set position = 'Trainer'
  where exists (select 1 from public.tbl_trainer t where t.employeeid = e.employeeid);
update public.tbl_employee e set position = 'Admin'
  where exists (select 1 from public.tbl_admin a where a.employeeid = e.employeeid)
    and not exists (select 1 from public.tbl_trainer t where t.employeeid = e.employeeid);
update public.tbl_employee e set position = 'Owner'
  where exists (select 1 from public.tbl_owner o where o.employeeid = e.employeeid);

-- Remove an employee (owner only). Their attendance history is kept, so an employee
-- who has attendance rows cannot be deleted: set them to Inactive instead.
create or replace function public.remove_employee(p_employee_id integer)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_user_id integer;
  v_member_type integer;
begin
  if not exists (
    select 1 from public.tbl_user u join public.tbl_usertype t on t.usertypeid = u.usertypeid
    where u.authid = auth.uid() and lower(t.typename) = 'owner'
  ) then raise exception 'Owner access required'; end if;

  if exists (select 1 from public.tbl_owner where employeeid = p_employee_id) then
    raise exception 'The owner cannot be removed here';
  end if;
  if exists (select 1 from public.tbl_employeeattendance where employeeid = p_employee_id) then
    raise exception 'This employee has attendance history. Set their status to Inactive instead.';
  end if;

  select userid into v_user_id from public.tbl_employee where employeeid = p_employee_id;
  delete from public.tbl_admin   where employeeid = p_employee_id;
  delete from public.tbl_trainer where employeeid = p_employee_id;
  delete from public.tbl_employee where employeeid = p_employee_id;

  -- Their login (if any) goes back to a plain Member account.
  if v_user_id is not null then
    select usertypeid into v_member_type from public.tbl_usertype where lower(typename) = 'member' limit 1;
    update public.tbl_user set usertypeid = v_member_type where userid = v_user_id;
  end if;
end;
$$;
revoke all on function public.remove_employee(integer) from public, anon;
grant execute on function public.remove_employee(integer) to authenticated;

-- Owners and admins can already read every tbl_employeeattendance row ("empatt read" policy),
-- which is what the personal attendance log on the profile pages uses.

-- Owners/Admins upload staff photos to the employees/ and trainers/ folders of profile-images.
drop policy if exists "staff photos admin upload" on storage.objects;
create policy "staff photos admin upload" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] in ('employees', 'trainers')
    and public.is_admin()
  );
