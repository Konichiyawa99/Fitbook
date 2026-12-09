-- Fixes: "Could not choose the best candidate function between:
--   public.save_package_session(p_id, p_day, p_session) and
--   public.save_package_session(p_id, p_day, p_session, p_replace)"
-- The database has TWO versions of the function. Drop the old 3-argument one; the 4-argument one
-- (from supabase-session-review.sql) keeps working because p_replace has a default.
-- Run this ONCE in the Supabase SQL Editor.
drop function if exists public.save_package_session(int,date,jsonb);
