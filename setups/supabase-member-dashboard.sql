-- Safe, repeatable member-dashboard migration. Run after supabase-schema.sql.
-- Adds only missing profile/dashboard fields and preserves existing records.

alter table public.tbl_member
  add column if not exists height_feet smallint,
  add column if not exists height_inches smallint,
  add column if not exists weight_kg numeric(5,2),
  add column if not exists birthdate date,
  add column if not exists profile_image_url text;

-- Public profile images are stored under a folder named for the Auth user ID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-images', 'profile-images', true, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "profile photos public read" on storage.objects;
create policy "profile photos public read" on storage.objects
  for select to public using (bucket_id = 'profile-images');

drop policy if exists "profile photos own upload" on storage.objects;
create policy "profile photos own upload" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "profile photos own update" on storage.objects;
create policy "profile photos own update" on storage.objects
  for update to authenticated using (
    bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text
  ) with check (
    bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text
  );

alter table public.tbl_schedule
  add column if not exists duration_minutes smallint not null default 60;

create unique index if not exists tbl_member_userid_unique
  on public.tbl_member (userid);

drop index if exists public.tbl_member_userid_key;

create table if not exists public.tbl_announcement (
  announcementid uuid primary key default gen_random_uuid(),
  title varchar(60) not null default '',
  author varchar(100) not null,
  message varchar(200) not null,
  audience varchar(20) not null check (audience in ('all', 'trainer', 'member')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

alter table public.tbl_announcement enable row level security;
grant select, insert, delete on public.tbl_announcement to authenticated;

drop policy if exists "announcements audience read" on public.tbl_announcement;
create policy "announcements audience read"
  on public.tbl_announcement for select to authenticated
  using (
    public.is_admin()
    or (
      expires_at > now()
      and (
        audience = 'all'
        or (
          audience = 'member'
          and public.current_user_type_id() = (
            select usertypeid from public.tbl_usertype where typename = 'Member' limit 1
          )
        )
        or (
          audience = 'trainer'
          and public.current_user_type_id() = (
            select usertypeid from public.tbl_usertype where typename = 'Trainer' limit 1
          )
        )
      )
    )
  );

drop policy if exists "announcements admin manage" on public.tbl_announcement;
create policy "announcements admin manage"
  on public.tbl_announcement for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  new_user_id int;
  first_name text;
  last_name text;
begin
  first_name := coalesce(
    new.raw_user_meta_data->>'first_name',
    split_part(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)), ' ', 1)
  );
  last_name := coalesce(
    nullif(btrim(new.raw_user_meta_data->>'last_name'), ''),
    nullif(btrim(regexp_replace(
      coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
      '^[^ ]+[ ]*',
      ''
    )), ''),
    ''
  );

  insert into public.tbl_user (authid, usertypeid, username, email, lastlogin)
  values (
    new.id,
    (select usertypeid from public.tbl_usertype where typename = 'Member' limit 1),
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    new.email,
    current_date
  )
  on conflict (authid) do update set email = excluded.email
  returning userid into new_user_id;

  insert into public.tbl_member (userid, firstname, lastname)
  values (new_user_id, first_name, last_name)
  on conflict (userid) do nothing;

  return new;
end;
$$;

-- Repair profile rows for accounts that existed before this trigger was installed.
insert into public.tbl_user (authid, usertypeid, username, email, lastlogin)
select
  a.id,
  (select usertypeid from public.tbl_usertype where typename = 'Member' limit 1),
  coalesce(a.raw_user_meta_data->>'username', split_part(a.email, '@', 1)),
  a.email,
  current_date
from auth.users a
on conflict (authid) do nothing;

insert into public.tbl_member (userid, firstname, lastname)
select
  u.userid,
  coalesce(a.raw_user_meta_data->>'first_name', split_part(u.username, ' ', 1)),
  coalesce(
    nullif(btrim(a.raw_user_meta_data->>'last_name'), ''),
    nullif(btrim(regexp_replace(coalesce(u.username, ''), '^[^ ]+[ ]*', '')), ''),
    ''
  )
from public.tbl_user u
join auth.users a on a.id = u.authid
join public.tbl_usertype t on t.usertypeid = u.usertypeid
where t.typename = 'Member'
on conflict (userid) do nothing;

update public.tbl_member m
set
  firstname = coalesce(
    nullif(btrim(m.firstname), ''),
    nullif(btrim(a.raw_user_meta_data->>'first_name'), ''),
    split_part(coalesce(nullif(btrim(u.username), ''), split_part(a.email, '@', 1)), ' ', 1)
  ),
  lastname = coalesce(
    nullif(btrim(m.lastname), ''),
    nullif(btrim(a.raw_user_meta_data->>'last_name'), ''),
    nullif(btrim(regexp_replace(coalesce(u.username, ''), '^[^ ]+[ ]*', '')), ''),
    ''
  )
from public.tbl_user u
join auth.users a on a.id = u.authid
join public.tbl_usertype t on t.usertypeid = u.usertypeid
where m.userid = u.userid
  and t.typename = 'Member'
  and (nullif(btrim(m.firstname), '') is null or nullif(btrim(m.lastname), '') is null);
