-- Trainer review of booked package sessions.
-- Run AFTER supabase-booking-payments.sql. Safe to run more than once.
--
-- Rules enforced here (the app also hides the buttons, but the database is the authority):
--   pending   -> the member can still edit or cancel the session
--   confirmed -> the trainer accepted: the member can no longer edit or cancel (refund) it
--   rejected  -> the trainer declined: the member cannot cancel it, they can only change it
--                (same day, new time/trainer) or move it to a different date
begin;

alter table public.package_session
  add column if not exists trainer_status text not null default 'pending',
  add column if not exists reviewed_at timestamptz;
alter table public.package_session drop constraint if exists package_session_trainer_status_check;
alter table public.package_session add constraint package_session_trainer_status_check
  check (trainer_status in ('pending','confirmed','rejected'));

-- A rejected session no longer holds the member's or the trainer's time slot.
drop index if exists public.package_member_time;
drop index if exists public.package_trainer_time;
create unique index package_member_time  on public.package_session(memberid,day,starts) where active and trainer_status<>'rejected';
create unique index package_trainer_time on public.package_session(trainer,day,starts)  where active and trainer_status<>'rejected';

-- package_session.trainer stores the coach's display name (e.g. "Coach Irene").
-- A session belongs to the signed-in trainer when that name, minus the "Coach " prefix, equals their first name.
create or replace function public.is_my_session(p_trainer text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.tbl_trainer t join public.tbl_employee e on e.employeeid=t.employeeid
    where t.trainerid=public.current_trainer_id()
      and lower(trim(regexp_replace(coalesce(p_trainer,''),'^coach\s+','','i')))=lower(trim(e.firstname)));
$$;

-- Member: save / edit / move / cancel one session. p_replace = a REJECTED date being moved to p_day.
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

-- Trainer: the requests assigned to me.
create or replace function public.trainer_session_requests()
returns table(booking_id int, session_day date, starts time, member_name text, class_name text,
  session_type text, difficulty text, status text)
language sql stable security definer set search_path=public,pg_temp as $$
  select s.bookingid,s.day,s.starts,
    coalesce(nullif(trim(concat_ws(' ',m.firstname,m.lastname)),''),'Member #'||m.memberid),
    p.item_name,s.session_type,s.difficulty,s.trainer_status
  from public.package_session s
  join public.tbl_member m on m.memberid=s.memberid
  join public.tbl_payment p on p.bookingid=s.bookingid
  where s.active and public.is_my_session(s.trainer) and lower(p.paymentstatus)<>'rejected'
    and s.day>=(now() at time zone 'Asia/Manila')::date
  order by s.day,s.starts;
$$;

-- Trainer: accept or reject one pending session. A decision is final for the trainer.
create or replace function public.review_package_session(p_booking int,p_day date,p_decision text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.package_session%rowtype;
begin
 if p_decision is null or p_decision not in ('confirmed','rejected') then raise exception 'Invalid decision.'; end if;
 select * into s from public.package_session where bookingid=p_booking and day=p_day and active for update;
 if not found or not public.is_my_session(s.trainer) then raise exception 'This session is not assigned to you.'; end if;
 if exists(select 1 from public.tbl_payment where bookingid=p_booking and lower(paymentstatus)='rejected')
   then raise exception 'The member''s payment was rejected.'; end if;
 if s.trainer_status<>'pending' then raise exception 'This session was already reviewed.'; end if;
 if (p_day+s.starts) at time zone 'Asia/Manila' <= now() then raise exception 'This session has already started.'; end if;
 update public.package_session set trainer_status=p_decision,reviewed_at=now() where bookingid=p_booking and day=p_day;
end $$;

revoke all on function public.save_package_session(int,date,jsonb,date),public.trainer_session_requests(),
  public.review_package_session(int,date,text),public.is_my_session(text) from public,anon;
grant execute on function public.save_package_session(int,date,jsonb,date),public.trainer_session_requests(),
  public.review_package_session(int,date,text),public.is_my_session(text) to authenticated;

notify pgrst,'reload schema';
commit;
