-- Run this ONCE in the Supabase SQL Editor (safe to run again).
-- Rule: a member can only book a class for the NEXT day or later, never the same day.
-- Enforced on the server, so it cannot be bypassed from the browser. Uses Manila time.
-- It re-creates the two booking functions with one extra check each; permissions are kept.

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
   if day is null or day <= (now() at time zone 'Asia/Manila')::date then raise exception 'Classes can only be booked from the next day. Same-day booking is not available.'; end if;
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
   if coalesce(p_order->>'variant','')<>'' and (catalog.class_key not in ('boxing','muaythai') or p_order->>'variant' not in ('Solo Training','Personal Training','Buddy Training'))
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

-- Only ONE version of save_package_session may exist (two versions make PostgREST fail with
-- "Could not choose the best candidate function"), so the old 3-argument one is dropped first.
drop function if exists public.save_package_session(int,date,jsonb);
create or replace function public.save_package_session(p_id int,p_day date,p_session jsonb,p_replace date default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare mid int:=public.current_member_id(); pay public.tbl_payment%rowtype; lim int; t time; cur public.package_session%rowtype; had boolean;
begin
 select * into strict pay from public.tbl_payment where paymentid=p_id and memberid=mid and item_kind='package' for update;
 if lower(pay.paymentstatus) not in ('pending','verified') then raise exception 'This payment was rejected.'; end if;
 select * into cur from public.package_session where bookingid=pay.bookingid and day=p_day;
 had:=found;
 if p_session is null then
   if had and cur.trainer_status='confirmed' then raise exception 'The trainer already confirmed this session. It can no longer be cancelled or refunded.'; end if;
   if had and cur.trainer_status='rejected' then raise exception 'A rejected session cannot be cancelled. Change it or pick a different date.'; end if;
   delete from public.package_session where bookingid=pay.bookingid and day=p_day; return;
 end if;
 if had and cur.trainer_status='confirmed' then raise exception 'The trainer already confirmed this session. It can no longer be edited.'; end if;
 if p_replace is not null then
   delete from public.package_session where bookingid=pay.bookingid and day=p_replace and trainer_status='rejected';
   if not found then raise exception 'Only a rejected session can be moved to a different date.'; end if;
 end if;
 if p_day <= (now() at time zone 'Asia/Manila')::date then raise exception 'Classes can only be booked from the next day. Same-day booking is not available.'; end if;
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
 on conflict(bookingid,day) do update set starts=excluded.starts,trainer=excluded.trainer,session_type=excluded.session_type,
   difficulty=excluded.difficulty,trainer_status='pending',reviewed_at=null;
exception when unique_violation then raise exception 'This time is already booked. Choose another time.';
end $$;
