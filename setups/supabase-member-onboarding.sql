-- Run once before deploying the database-backed welcome popup.
begin;

alter table public.tbl_member
  add column if not exists has_illness boolean,
  add column if not exists illness_types text[],
  add column if not exists illness_notes text,
  add column if not exists fitness_goal text,
  add column if not exists rules_accepted_at timestamptz;

-- Existing accounts have already passed their first account creation.
-- Only rows created after this migration remain eligible for onboarding.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tbl_member'
      and column_name = 'onboarding_completed_at'
  ) then
    alter table public.tbl_member add column onboarding_completed_at timestamptz;
    update public.tbl_member set onboarding_completed_at = now();
  end if;
end $$;

commit;
