-- Real class subscribers for Member Progress (trainer) and Members Management (admin / owner).
-- Run AFTER supabase-booking-payments.sql, supabase-trainer-migration.sql, supabase-member-dashboard.sql and supabase-session-review.sql.
-- Safe to run more than once.
begin;

-- Staff can take a member off a class list without deleting the payment record.
create table if not exists public.class_member_removed (
  paymentid int primary key references public.tbl_payment(paymentid) on delete cascade,
  removed_at timestamptz not null default now()
);
alter table public.class_member_removed enable row level security;

-- The classes the signed-in trainer teaches (their specialization).
create or replace function public.my_trainer_classes()
returns text[] language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce((select t.specialties from public.tbl_trainer t
    where t.trainerid=public.current_trainer_id()),'{}'::text[]);
$$;

-- One row per member per class: their newest package that was not rejected or removed.
-- Admin / Owner see every class. A trainer sees only the classes in their specialization.
create or replace function public.class_subscribers()
returns table(payment_id int, member_id int, class_key text, first_name text, last_name text,
  age int, gender text, contact text, email text, photo text, package_label text,
  session_limit int, unit text, units int, paid_on date, payment_status text)
language sql stable security definer set search_path=public,pg_temp as $$
  select distinct on (m.memberid, p.order_details->>'classKey')
    p.paymentid::int, m.memberid::int, p.order_details->>'classKey',
    m.firstname::text, m.lastname::text, m.age::int, m.sex::text, m.phonenumber::text,
    coalesce(u.email,p.contact_email)::text, m.profile_image_url::text, p.package_label::text,
    b.session_limit::int, p.order_details->>'unit', (p.order_details->>'units')::int,
    (p.paymentdate at time zone 'Asia/Manila')::date, lower(p.paymentstatus)::text
  from public.tbl_payment p
  join public.tbl_member m on m.memberid=p.memberid
  left join public.tbl_user u on u.userid=m.userid
  left join public.tbl_booking b on b.bookingid=p.bookingid
  where p.item_kind='package'
    and lower(p.paymentstatus) in ('pending','verified')
    and not exists(select 1 from public.class_member_removed r where r.paymentid=p.paymentid)
    and (public.is_admin() or (
      p.order_details->>'classKey' = any(public.my_trainer_classes())
      -- Trainer: only members with at least one session THIS trainer accepted in Commission.
      and exists(select 1 from public.package_session s
        where s.bookingid=p.bookingid and s.active and s.trainer_status='confirmed'
          and public.is_my_session(s.trainer))))
  order by m.memberid, p.order_details->>'classKey', p.paymentdate desc, p.paymentid desc;
$$;

create or replace function public.remove_class_subscriber(p_member int,p_class text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Staff access required.'; end if;
  insert into public.class_member_removed(paymentid)
  select paymentid from public.tbl_payment
    where memberid=p_member and item_kind='package' and order_details->>'classKey'=p_class
  on conflict do nothing;
end $$;

revoke all on function public.my_trainer_classes(),public.class_subscribers(),
  public.remove_class_subscriber(int,text) from public,anon;
grant execute on function public.my_trainer_classes(),public.class_subscribers(),
  public.remove_class_subscriber(int,text) to authenticated;

notify pgrst,'reload schema';
commit;
