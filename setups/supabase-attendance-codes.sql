-- Run in the Supabase SQL editor. Codes are issued to the signed-in member and
-- redeemed only by an Owner/Admin. The database, not QR text, identifies them.
create table if not exists public.gtg_attendance_code (
  code text primary key,
  memberid integer not null references public.tbl_member(memberid) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.gtg_attendance_code enable row level security;

create or replace function public.issue_attendance_code(p_code text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_member integer;
begin
  select m.memberid into v_member from public.tbl_member m
  join public.tbl_user u on u.userid = m.userid where u.authid = auth.uid();
  if v_member is null then raise exception 'Member account required'; end if;
  if p_code !~ '^[A-HJ-NP-Z2-9]{6}$' then raise exception 'Invalid attendance code'; end if;
  delete from public.gtg_attendance_code where memberid = v_member or expires_at < now();
  insert into public.gtg_attendance_code(code,memberid,expires_at)
  values (p_code,v_member,now() + interval '5 minutes');
end;
$$;

create or replace function public.redeem_attendance_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_member integer; v_open integer; v_name text; v_action text;
begin
  if not exists (select 1 from public.tbl_user u join public.tbl_usertype t using(usertypeid)
    where u.authid = auth.uid() and lower(t.typename) in ('owner','admin')) then
    raise exception 'Staff account required';
  end if;
  select c.memberid into v_member from public.gtg_attendance_code c
    where c.code = upper(btrim(p_code)) and c.expires_at > now() for update;
  if v_member is null then raise exception 'Code not found or expired'; end if;
  select concat_ws(' ',m.firstname,m.lastname) into v_name from public.tbl_member m where m.memberid = v_member;
  select memberattendanceid into v_open from public.tbl_memberattendance
    where memberid = v_member and timeout is null
    order by timein desc limit 1 for update;
  if v_open is null then
    insert into public.tbl_memberattendance(memberid,timein,status,scancode)
    values(v_member,now(),'Present',left(p_code,50));
    v_action := 'in';
  else
    update public.tbl_memberattendance set timeout = now(), status = 'Completed'
      where memberattendanceid = v_open;
    v_action := 'out';
  end if;
  delete from public.gtg_attendance_code where code = upper(btrim(p_code));
  return jsonb_build_object('name',v_name,'action',v_action);
end;
$$;
revoke all on function public.issue_attendance_code(text), public.redeem_attendance_code(text) from public, anon;
grant execute on function public.issue_attendance_code(text), public.redeem_attendance_code(text) to authenticated;

-- Push check-ins and check-outs to open member Attendance pages.
do $$ begin
  if not exists (select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tbl_memberattendance') then
    alter publication supabase_realtime add table public.tbl_memberattendance;
  end if;
end $$;
