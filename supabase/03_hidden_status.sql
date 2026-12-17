-- =====================================================================
-- Gifty Quill — Customer Review System: separate "hidden" state
-- Run in Supabase Dashboard → SQL Editor. If Supabase warns about a
-- "destructive operation", click "Run this query" (it only replaces the
-- list of allowed status words; no reviews are deleted).
--
--   pending  → waiting for the owner
--   approved → shown on the website
--   hidden   → was shown, owner took it off the website (kept, not deleted)
--   rejected → never shown
-- =====================================================================

-- Remove the old status rule, whatever its name is
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.reviews'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.reviews drop constraint %I', c.conname);
  end loop;
end $$;

-- New rule with "hidden" added
alter table public.reviews add constraint reviews_status_check
  check (status in ('pending', 'approved', 'hidden', 'rejected'));

-- Show the result: should list ... 'hidden' ...
select pg_get_constraintdef(oid) as allowed_status_words
from pg_constraint
where conrelid = 'public.reviews'::regclass and conname = 'reviews_status_check';
