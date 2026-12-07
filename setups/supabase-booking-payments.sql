-- Run after supabase-schema.sql and supabase-member-dashboard.sql.
begin;

alter table public.tbl_payment
  add column if not exists checkout_key uuid,
  add column if not exists item_kind text,
  add column if not exists item_name text,
  add column if not exists package_label text,
  add column if not exists contact_email text,
  add column if not exists checked_at timestamptz,
  add column if not exists order_details jsonb;
create unique index if not exists payment_checkout_key on public.tbl_payment(memberid,checkout_key);
alter table public.tbl_booking add column if not exists session_limit int;
alter table public.tbl_schedule add column if not exists from_timetable boolean not null default false;

-- Starter recurring classes from the existing calendar. Dated schedules take precedence.
create table if not exists public.booking_timetable (
  classesid int references public.tbl_classes on delete cascade,
  starts time not null,
  primary key(classesid,starts)
);
alter table public.booking_timetable enable row level security;
insert into public.tbl_classes(classcategoryid,classesname,capacity,difficulties,status)
select c.classcategoryid,c.categoryname,v.cap,v.level,'Active'
from (values ('yoga',20,'Advanced'),('zumba',25,'Advanced'),('boxing',5,'Beginner'),
 ('muaythai',15,'Intermediate'),('taekwondo',25,'Intermediate')) v(key,cap,level)
join public.tbl_classcategory c on c.class_key=v.key
where not exists(select from public.tbl_classes cl where cl.classcategoryid=c.classcategoryid);
insert into public.booking_timetable(classesid,starts)
select min(cl.classesid),v.starts::time
from (values ('yoga','08:00'),('zumba','09:00'),('muaythai','11:00'),
 ('taekwondo','13:00'),('boxing','15:00'),('yoga','17:00')) v(key,starts)
join public.tbl_classcategory c on c.class_key=v.key
join public.tbl_classes cl using(classcategoryid)
group by v.key,v.starts on conflict do nothing;

create table if not exists public.package_session (
  bookingid int not null references public.tbl_booking on delete cascade,
  memberid int not null references public.tbl_member,
  day date not null, starts time not null, trainer text not null, session_type text not null, difficulty text not null,
  active boolean not null default true,
  primary key(bookingid,day)
);
create unique index if not exists package_member_time on public.package_session(memberid,day,starts) where active;
create unique index if not exists package_trainer_time on public.package_session(trainer,day,starts) where active;
alter table public.package_session enable row level security;
drop policy if exists "read own package sessions" on public.package_session;
create policy "read own package sessions" on public.package_session for select to authenticated
 using(memberid=public.current_member_id() or public.is_admin());
grant select on public.package_session to authenticated;

create or replace function public.booking_slots(p_day date)
returns table(class_id int, schedule_id int, class_key text, class_name text, starts time, trainer text,
 difficulty text, capacity int, filled int, price numeric, duration int)
language sql stable security definer set search_path=public,pg_temp as $$
 with dated as (select * from public.tbl_schedule where scheduledate=p_day),
 slots as (
   select classesid,scheduleid,time,trainerid,slotsfilled,duration_minutes from dated
   union all
   select t.classesid,null,t.starts,null,0,60 from public.booking_timetable t
   where not exists(select from dated d where d.classesid=t.classesid and (not d.from_timetable or d.time=t.starts))
 )
 select cl.classesid,s.scheduleid,c.class_key,c.categoryname,s.time,
   coalesce(nullif(trim(concat_ws(' ',tr.firstname,tr.lastname)),''),'To be assigned'),
   coalesce(cl.difficulties,'All levels')::text,cl.capacity,coalesce(s.slotsfilled,0),
   q.price,coalesce(s.duration_minutes,60)::int
 from slots s join public.tbl_classes cl using(classesid) join public.tbl_classcategory c using(classcategoryid)
 left join public.vw_trainer_public tr using(trainerid)
 cross join lateral (select round((p->>1)::numeric / nullif((p->>0)::int,0),2) as price
   from jsonb_array_elements(c.options->'session') p where (p->>0)::int>0 order by (p->>0)::int limit 1) q
 where lower(coalesce(cl.status,'active')) not in ('inactive','cancelled','archived')
 order by s.time,cl.classesid;
$$;

create or replace function public.submit_checkout(p_key uuid,p_order jsonb,p_method text,p_reference text,p_email text,p_total numeric)
returns int language plpgsql security definer set search_path=public,pg_temp as $$
declare
 mid int := public.current_member_id(); pid int; bid int; sid int; slot record; catalog public.tbl_classcategory%rowtype;
 kind text := p_order->>'kind'; unit text:=p_order->>'unit'; units int:=(p_order->>'units')::int;
 extra int:=coalesce((p_order->>'extra')::int,0); equipment record; qty int; unit_price numeric;
 amount numeric:=0; name text; label text; allowed_sessions int; day date:=(p_order->>'day')::date;
begin
 if mid is null or p_key is null then raise exception 'Sign in with a member account to book.'; end if;
 perform pg_advisory_xact_lock(mid,hashtext(p_key::text));
 select paymentid into pid from public.tbl_payment where memberid=mid and checkout_key=p_key;
 if found then return pid; end if;
 if p_method is null or p_method not in ('GCash','Maya','Card terminal','Bank Transfer','Pay at Front Desk')
   or (p_method<>'Pay at Front Desk' and nullif(trim(p_reference),'') is null)
   or length(p_reference)>50 or nullif(trim(p_email),'') is null then raise exception 'Check the payment method, email and reference.'; end if;

 if kind='calendar' then
   perform pg_advisory_xact_lock((p_order->>'classId')::int,day-date '2000-01-01');
   select * into strict slot from public.booking_slots(day) where class_id=(p_order->>'classId')::int
     and starts=(p_order->>'starts')::time and (p_order->>'scheduleId' is null or schedule_id=(p_order->>'scheduleId')::int);
   if (day+slot.starts) at time zone 'Asia/Manila' <= now() then raise exception 'This session has started.'; end if;
   sid:=slot.schedule_id;
   if sid is null then
     insert into public.tbl_schedule(classesid,scheduledate,time,from_timetable) values(slot.class_id,day,slot.starts,true) returning scheduleid into sid;
   end if;
   if exists(select from public.tbl_booking where scheduleid=sid and memberid=mid and lower(status) not in ('rejected','cancelled'))
     then raise exception 'You already booked this session.'; end if;
   update public.tbl_schedule set slotsfilled=coalesce(slotsfilled,0)+1 where scheduleid=sid and coalesce(slotsfilled,0)<slot.capacity;
   if not found then raise exception 'This session is full.'; end if;
   name:=slot.class_name; label:=to_char(day,'Mon DD, YYYY') || ' · ' || to_char(slot.starts,'HH12:MI AM');
   amount:=slot.price; allowed_sessions:=1;
 elsif kind='package' then
   select * into strict catalog from public.tbl_classcategory where class_key=p_order->>'classKey';
   if unit is null or unit not in ('session','month') or extra not between 0 and 10 or units is null or units<1 then raise exception 'Invalid package.'; end if;
   select (p->>1)::numeric into strict amount from jsonb_array_elements(catalog.options->unit) p where (p->>0)::int=units;
   if coalesce(p_order->>'variant','')<>'' and (catalog.class_key<>'boxing' or p_order->>'variant' not in ('Personal Training','Buddy Training'))
      then raise exception 'Unknown training option.'; end if;
   if extra>0 and catalog.class_key not in ('boxing','muaythai','taekwondo','yoga','zumba') then raise exception 'Extra sessions unavailable.'; end if;
   amount:=amount+extra*400; allowed_sessions:=case when unit='session' then units+extra end;
   name:=catalog.categoryname; label:=concat_ws(' · ', nullif(p_order->>'variant',''),units||' '||unit||case when units=1 then '' else 's' end)
      ||case when extra>0 then ' + '||extra||' extra' else '' end;
 elsif kind='equipment' then name:='Equipment orders'; label:='Equipment';
 else raise exception 'Unknown checkout type.'; end if;

 for equipment in select * from jsonb_each_text(coalesce(p_order->'equipment','{}'::jsonb)) loop
   qty:=equipment.value::int;
   unit_price:=case equipment.key when 'boxing-gloves' then 50 when 'muaythai-gloves' then 50 when 'hand-wraps' then 40 end;
   if qty is null or qty not between 1 and 10 or unit_price is null or kind='calendar' or
     (kind='package' and not ((catalog.class_key='boxing' and equipment.key in ('boxing-gloves','hand-wraps'))
       or (catalog.class_key='muaythai' and equipment.key in ('muaythai-gloves','hand-wraps'))))
     then raise exception 'Invalid equipment selection.'; end if;
   amount:=amount+qty*unit_price;
 end loop;
 if amount is distinct from p_total or amount<=0 then raise exception 'The price has changed. Reopen checkout to see the current total.'; end if;
 if kind<>'equipment' then
   insert into public.tbl_booking(memberid,scheduleid,status,session_limit) values(mid,sid,'Pending',allowed_sessions) returning bookingid into bid;
 end if;
 insert into public.tbl_payment(memberid,bookingid,checkout_key,item_kind,item_name,package_label,
   order_details,paymentstatus,paymentmethod,referenceno,contact_email,amountpaid)
 values(mid,bid,p_key,kind,name,label,p_order,'Pending',p_method,nullif(trim(p_reference),''),p_email,amount) returning paymentid into pid;
 return pid;
end $$;

create or replace function public.review_payment(p_id int,p_expected text,p_status text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare pay public.tbl_payment%rowtype; sid int;
begin
 if not exists(select from public.tbl_usertype where usertypeid=public.current_user_type_id() and typename='Owner') then raise exception 'Owner access required.'; end if;
 select * into strict pay from public.tbl_payment where paymentid=p_id for update;
 if lower(pay.paymentstatus) is distinct from p_expected or not ((p_expected='pending' and p_status in ('verified','rejected'))
   or (p_expected in ('verified','rejected') and p_status='pending')) or p_status is null then raise exception 'Refresh to review the current payment status.'; end if;
 if pay.item_kind is not null and pay.bookingid is not null then
   select scheduleid into sid from public.tbl_booking where bookingid=pay.bookingid for update;
   if sid is not null and p_status='rejected' then
     update public.tbl_schedule set slotsfilled=greatest(0,slotsfilled-1) where scheduleid=sid;
   elsif sid is not null and p_expected='rejected' then
     perform 1 from public.tbl_schedule where scheduleid=sid for update;
     if exists(select from public.tbl_booking where scheduleid=sid and memberid=pay.memberid and bookingid<>pay.bookingid and status in ('Pending','Confirmed'))
       then raise exception 'The member already rebooked this session.'; end if;
     update public.tbl_schedule s set slotsfilled=coalesce(slotsfilled,0)+1 from public.tbl_classes c
       where s.scheduleid=sid and c.classesid=s.classesid and coalesce(s.slotsfilled,0)<c.capacity;
     if not found then raise exception 'This session is full.'; end if;
   end if;
   if pay.item_kind='package' and (p_status='rejected' or p_expected='rejected') then
     update public.package_session set active=(p_status<>'rejected') where bookingid=pay.bookingid;
   end if;
   update public.tbl_booking set status=case when p_status='verified' then 'Confirmed' else initcap(p_status) end where bookingid=pay.bookingid;
 end if;
 update public.tbl_payment set paymentstatus=initcap(p_status),checked_at=case when p_status<>'pending' then now() end where paymentid=p_id;
end $$;

create or replace function public.save_package_session(p_id int,p_day date,p_session jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare mid int:=public.current_member_id(); pay public.tbl_payment%rowtype; lim int; t time;
begin
 select * into strict pay from public.tbl_payment where paymentid=p_id and memberid=mid and item_kind='package' for update;
 if lower(pay.paymentstatus) not in ('pending','verified') then raise exception 'This payment was rejected.'; end if;
 if p_session is null then delete from public.package_session where bookingid=pay.bookingid and day=p_day; return; end if;
 t:=(p_session->>'time')::time;
 if (p_day+t) at time zone 'Asia/Manila' <= now() or nullif(trim(p_session->>'trainer'),'') is null
   or nullif(trim(p_session->>'type'),'') is null or p_session->>'level' not in ('Beginner','Intermediate','Advanced')
   then raise exception 'Choose a future session, trainer and difficulty.'; end if;
 if pay.order_details->>'unit'='month' and p_day >=
   (pay.paymentdate at time zone 'Asia/Manila')::date + make_interval(months=>(pay.order_details->>'units')::int)
   then raise exception 'Choose a date within the membership period.'; end if;
 select session_limit into lim from public.tbl_booking where bookingid=pay.bookingid;
 if lim is not null and (select count(*) from public.package_session where bookingid=pay.bookingid and day<>p_day)>=lim
   then raise exception 'All sessions in this package are booked.'; end if;
 insert into public.package_session(bookingid,memberid,day,starts,trainer,session_type,difficulty)
 values(pay.bookingid,mid,p_day,t,p_session->>'trainer',p_session->>'type',p_session->>'level')
 on conflict(bookingid,day) do update set starts=excluded.starts,trainer=excluded.trainer,session_type=excluded.session_type,difficulty=excluded.difficulty;
exception when unique_violation then raise exception 'This time is already booked. Choose another time.';
end $$;

-- All checkout writes go through these transactions. The original read policies remain in force.
revoke insert,update,delete on public.tbl_payment,public.tbl_booking,public.package_session from public,anon,authenticated;
revoke all on function public.submit_checkout(uuid,jsonb,text,text,text,numeric),public.review_payment(int,text,text),
 public.save_package_session(int,date,jsonb),public.booking_slots(date) from public,anon;
grant execute on function public.submit_checkout(uuid,jsonb,text,text,text,numeric),public.review_payment(int,text,text),
 public.save_package_session(int,date,jsonb),public.booking_slots(date) to authenticated;
-- Revenue is recognized when the owner verifies receipt. Undo/reject removes it.
create or replace function public.payment_report(p_months int default 1)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare today date:=(now() at time zone 'Asia/Manila')::date;
 first_month date:=date_trunc('month',today)::date; report jsonb;
begin
 if not public.is_admin() then raise exception 'Staff access required.'; end if;
 if p_months is null or p_months not in (1,3,6,12) then raise exception 'Invalid period.'; end if;
 with verified as (
   select (coalesce(checked_at,paymentdate) at time zone 'Asia/Manila')::date as day,
     amountpaid,memberid,item_kind,item_name from public.tbl_payment where lower(paymentstatus)='verified'
 ), months as (
   select d::date as month from generate_series(first_month-(p_months-1)*interval '1 month',first_month,interval '1 month') d
 ), totals as (
   select month,coalesce(sum(amountpaid),0) as amount from months left join verified
     on day>=month and day<month+interval '1 month' group by month
 ), registrations as (
   select (a.created_at at time zone 'Asia/Manila')::date as joined
   from public.tbl_member m join public.tbl_user u using(userid)
   join public.tbl_usertype t using(usertypeid) join auth.users a on a.id=u.authid where t.typename='Member'
 ), days as (
   select d::date as day from generate_series((select min(month) from months),today,interval '1 day') d
 ), daily as (
   select d.day,count(distinct a.memberid) as attendees from days d left join public.tbl_memberattendance a
     on a.timein >= (d.day::timestamp at time zone 'Asia/Manila')
     and a.timein < ((d.day+1)::timestamp at time zone 'Asia/Manila') group by d.day
 ), monthly as (
   select t.*,(select count(*) from registrations where joined < t.month+interval '1 month') as members,
     (select count(*) from registrations where joined>=t.month and joined<t.month+interval '1 month') as new_members,
     (select avg(attendees) from daily where day>=t.month and day<t.month+interval '1 month') as avg_attendance
   from totals t
 ), classes as (
   select item_name as name,count(distinct memberid) as members from verified
   where day >= (select min(month) from months) and item_kind in ('package','calendar') group by item_name
 )
 select jsonb_build_object('today',coalesce((select sum(amountpaid) from verified where day=today),0),
   'attendees',(select attendees from daily where day=today),
   'avgAttendance',(select avg(attendees) from daily),
   'weekdays',(select jsonb_object_agg(weekday,n) from
     (select extract(dow from day)::int weekday,avg(attendees) n from daily group by 1) w),
   'months',(select jsonb_agg(to_jsonb(t) order by month) from monthly t),
   'classes',coalesce((select jsonb_agg(to_jsonb(c) order by members desc,name) from classes c),'[]'::jsonb))
 into report;
 return report;
end $$;
revoke all on function public.payment_report(int) from public,anon;
grant execute on function public.payment_report(int) to authenticated;

notify pgrst,'reload schema';
commit;
