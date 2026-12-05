-- Repeatable feedback fields for the member form and staff feedback summary.
alter table public.tbl_feedback
  add column if not exists target varchar(100),
  add column if not exists rating smallint,
  add column if not exists reviewed boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'tbl_feedback_rating_check'
      and conrelid = 'public.tbl_feedback'::regclass
  ) then
    alter table public.tbl_feedback
      add constraint tbl_feedback_rating_check
      check (rating is null or rating between 1 and 5);
  end if;
end;
$$;

grant select, insert, update, delete on public.tbl_feedback to authenticated;
grant usage, select on sequence public.tbl_feedback_feedbackid_seq to authenticated;
