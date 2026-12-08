-- Run after supabase-schema.sql. Keeps non-class events separate from bookable tbl_schedule rows.
create table if not exists public.staff_calendar_event (
  eventid bigint generated always as identity primary key,
  eventdate date not null,
  event_type text not null check (event_type in ('Training','Maintenance','Holiday')),
  title text not null default '',
  description text not null default '',
  trainerid int references public.tbl_trainer(trainerid) on delete set null,
  starts time not null,
  ends time not null,
  constraint staff_calendar_time_check check (ends > starts)
);
create index if not exists staff_calendar_event_date on public.staff_calendar_event(eventdate);
alter table public.staff_calendar_event enable row level security;
drop policy if exists "staff calendar read" on public.staff_calendar_event;
create policy "staff calendar read" on public.staff_calendar_event
  for select to authenticated using (public.is_staff());
drop policy if exists "staff calendar manage" on public.staff_calendar_event;
create policy "staff calendar manage" on public.staff_calendar_event
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.staff_calendar_event to authenticated;
grant usage, select on sequence public.staff_calendar_event_eventid_seq to authenticated;
