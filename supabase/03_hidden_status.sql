-- =====================================================================
-- Gifty Quill — Customer Review System: separate "hidden" state
-- Run ONCE in Supabase Dashboard → SQL Editor (a second run would move
-- any later-rejected reviews into Hidden)
--
--   pending  → waiting for the owner
--   approved → shown on the website
--   hidden   → was shown, owner took it off the website (kept, not deleted)
--   rejected → never shown
-- =====================================================================

alter table public.reviews drop constraint if exists reviews_status_check;
alter table public.reviews add constraint reviews_status_check
  check (status in ('pending', 'approved', 'hidden', 'rejected'));

-- Before this change "Hide from website" saved reviews as 'rejected'.
-- Move those to 'hidden' (on 17 Dec 2026 this was only the owner's own
-- test review — check the Rejected tab before running).
update public.reviews set status = 'hidden' where status = 'rejected';
