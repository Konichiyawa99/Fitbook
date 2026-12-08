-- Run in Supabase SQL Editor to install or update owner/admin sign-in tracking.
create table if not exists public.gtg_sign_in_audit (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  actor text not null,
  role text not null,
  email text not null,
  signed_in_at timestamptz not null default now()
);
create index if not exists gtg_sign_in_audit_time on public.gtg_sign_in_audit(signed_in_at desc);
alter table public.gtg_sign_in_audit enable row level security;
drop policy if exists "owner reads sign ins" on public.gtg_sign_in_audit;
create policy "owner reads sign ins" on public.gtg_sign_in_audit for select to authenticated
using (role in ('owner','admin') and exists (
  select 1 from public.tbl_user u join public.tbl_usertype t using(usertypeid)
  where u.authid = auth.uid() and lower(t.typename) = 'owner'
));

create or replace function public.record_sign_in()
returns void language plpgsql security definer set search_path = public
as $$
declare v_actor text; v_role text; v_email text;
begin
  select coalesce(nullif(btrim(u.username), ''), u.email), lower(t.typename), u.email
    into v_actor, v_role, v_email
  from public.tbl_user u join public.tbl_usertype t using(usertypeid)
  where u.authid = auth.uid();
  if coalesce(v_role,'') not in ('owner','admin') then return; end if;
  insert into public.gtg_sign_in_audit(user_id,actor,role,email)
    values(auth.uid(),v_actor,v_role,v_email);
end;
$$;
revoke all on function public.record_sign_in() from public, anon;
grant execute on function public.record_sign_in() to authenticated;
