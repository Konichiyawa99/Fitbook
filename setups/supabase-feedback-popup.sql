-- Check-out feedback popup + attachments. Run ONCE in the Supabase SQL editor,
-- AFTER supabase-feedback-migration.sql. Safe to re-run.
begin;

alter table public.tbl_feedback
  add column if not exists session_key text,        -- which session / visit was rated
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_type text;

-- One feedback per member per session / visit.
create unique index if not exists feedback_one_per_session
  on public.tbl_feedback (memberid, session_key);

-- Private bucket, 50 MB per file. Staff view files through short-lived signed links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback-attachments', 'feedback-attachments', false, 52428800,
  array['image/jpeg','image/png','image/gif','image/webp','image/heic','image/heif',
        'video/mp4','video/quicktime','video/webm','application/pdf','text/plain',
        'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "feedback files upload own" on storage.objects;
create policy "feedback files upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "feedback files read" on storage.objects;
create policy "feedback files read" on storage.objects for select to authenticated
  using (bucket_id = 'feedback-attachments'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "feedback files delete" on storage.objects;
create policy "feedback files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'feedback-attachments'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

notify pgrst, 'reload schema';
commit;
