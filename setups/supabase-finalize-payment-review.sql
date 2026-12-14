-- Apply to an existing database after supabase-booking-payments.sql.
create or replace function public.review_payment(p_id int,p_expected text,p_status text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare pay public.tbl_payment%rowtype; sid int;
begin
 if not exists(select from public.tbl_usertype where usertypeid=public.current_user_type_id() and typename='Owner') then raise exception 'Owner access required.'; end if;
 select * into strict pay from public.tbl_payment where paymentid=p_id for update;
 if p_expected is distinct from 'pending' or lower(pay.paymentstatus) is distinct from 'pending'
   or p_status is null or p_status not in ('verified','rejected')
   then raise exception 'Only pending payments can be verified or rejected.'; end if;
 if pay.item_kind is not null and pay.bookingid is not null then
   select scheduleid into sid from public.tbl_booking where bookingid=pay.bookingid for update;
   if sid is not null and p_status='rejected' then
     update public.tbl_schedule set slotsfilled=greatest(0,slotsfilled-1) where scheduleid=sid;
   end if;
   if pay.item_kind='package' and p_status='rejected' then
     update public.package_session set active=false where bookingid=pay.bookingid;
   end if;
   update public.tbl_booking set status=case when p_status='verified' then 'Confirmed' else initcap(p_status) end where bookingid=pay.bookingid;
 end if;
 update public.tbl_payment set paymentstatus=initcap(p_status),checked_at=now() where paymentid=p_id;
end $$;
