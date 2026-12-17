-- =====================================================================
-- Gifty Quill — Customer Review System (simple version)
-- Run ONCE in Supabase Dashboard → SQL Editor → New query → paste → Run
-- Project: gifty-quill-reviews (ap-south-1)
--
-- How it works:
--   * Owner (admin) creates a one-time review link per WhatsApp order.
--   * Customer opens giftyquill.com/review?c=<code> — no login.
--   * Review is saved as 'pending'; owner approves before it shows.
--   * Website reads approved reviews only, through get_approved_reviews().
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Admins — shop owner accounts allowed to make links and approve
-- ---------------------------------------------------------------------
create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
-- No policies and no grants: nobody can read or change this table
-- through the website. It is filled once from the SQL Editor.

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;


-- ---------------------------------------------------------------------
-- 2. Review links — one per order, works once
-- ---------------------------------------------------------------------
create table public.review_links (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique
                default substr(replace(gen_random_uuid()::text, '-', ''), 1, 24),
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 60),
  product       text not null check (char_length(btrim(product)) between 1 and 80),
  created_at    timestamptz not null default now(),
  used_at       timestamptz
);
alter table public.review_links enable row level security;

grant select, insert, update, delete on public.review_links to authenticated;

create policy "admins manage review links"
  on public.review_links for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));


-- ---------------------------------------------------------------------
-- 3. Reviews
-- ---------------------------------------------------------------------
create table public.reviews (
  id           uuid primary key default gen_random_uuid(),
  link_id      uuid not null unique references public.review_links (id) on delete restrict,
  display_name text not null check (char_length(display_name) between 1 and 40),
  rating       smallint not null check (rating between 1 and 5),
  body         text not null check (char_length(btrim(body)) between 1 and 1000),
  product      text not null,
  avatar_path  text,
  photo_paths  text[] not null default '{}' check (cardinality(photo_paths) <= 3),
  status       text not null default 'pending'
               check (status in ('pending', 'approved', 'rejected')),
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz
);
alter table public.reviews enable row level security;

grant select, update, delete on public.reviews to authenticated;

create policy "admins manage reviews"
  on public.reviews for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));


-- ---------------------------------------------------------------------
-- 4. Functions the public website calls (no login needed)
-- ---------------------------------------------------------------------

-- Opens a review link: returns who/what it is for, only if still unused.
create or replace function public.get_review_link(p_code text)
returns table (link_id uuid, customer_name text, product text)
language sql stable security definer set search_path = ''
as $$
  select l.id, l.customer_name, l.product
  from public.review_links l
  where l.code = p_code and l.used_at is null;
$$;

-- Saves a review and closes the link, in one step.
-- Name rule: empty → first letter of the owner-typed name + '***'
--            one letter → that letter + '***'   (e.g. Jack → J***)
create or replace function public.submit_review(
  p_code         text,
  p_display_name text,
  p_rating       int,
  p_body         text,
  p_avatar_path  text,
  p_photo_paths  text[]
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link    public.review_links%rowtype;
  v_name    text := btrim(coalesce(p_display_name, ''));
  v_photos  text[] := coalesce(p_photo_paths, '{}');
  v_pattern text;
  v_id      uuid;
begin
  select * into v_link
  from public.review_links
  where code = p_code and used_at is null
  for update;

  if not found then
    raise exception 'This review link is not valid or has already been used.';
  end if;

  if char_length(v_name) = 0 then
    v_name := upper(left(btrim(v_link.customer_name), 1)) || '***';
  elsif char_length(v_name) = 1 then
    v_name := upper(v_name) || '***';
  end if;

  -- Photos must be files uploaded into this link's own folder
  v_pattern := '^' || v_link.id::text || '/[A-Za-z0-9_-]+\.(webp|jpg)$';
  if p_avatar_path is not null and p_avatar_path !~ v_pattern then
    raise exception 'Invalid profile photo.';
  end if;
  if exists (select 1 from unnest(v_photos) as p where p !~ v_pattern) then
    raise exception 'Invalid product photo.';
  end if;

  insert into public.reviews (link_id, display_name, rating, body, product, avatar_path, photo_paths)
  values (v_link.id, v_name, p_rating, btrim(p_body), v_link.product, p_avatar_path, v_photos)
  returning id into v_id;

  update public.review_links set used_at = now() where id = v_link.id;

  return v_id;
end;
$$;

-- Approved reviews for the website (no private columns).
create or replace function public.get_approved_reviews()
returns table (
  id uuid, display_name text, rating smallint, body text, product text,
  avatar_path text, photo_paths text[], created_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.display_name, r.rating, r.body, r.product,
         r.avatar_path, r.photo_paths, r.created_at
  from public.reviews r
  where r.status = 'approved'
  order by r.created_at desc;
$$;

-- Used by the photo-upload rule below: link must be open, max 8 files.
create or replace function public.review_link_can_upload(p_folder text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
           select 1 from public.review_links l
           where l.id::text = p_folder and l.used_at is null
         )
     and (
           select count(*) from storage.objects o
           where o.bucket_id = 'review-photos'
             and (storage.foldername(o.name))[1] = p_folder
         ) < 8;
$$;


-- ---------------------------------------------------------------------
-- 5. Who may call which function
-- ---------------------------------------------------------------------
revoke all on function public.is_admin()                                        from public, anon, authenticated;
revoke all on function public.get_review_link(text)                             from public, anon, authenticated;
revoke all on function public.submit_review(text, text, int, text, text, text[]) from public, anon, authenticated;
revoke all on function public.get_approved_reviews()                            from public, anon, authenticated;
revoke all on function public.review_link_can_upload(text)                      from public, anon, authenticated;

grant execute on function public.is_admin()                                        to authenticated;
grant execute on function public.get_review_link(text)                             to anon, authenticated;
grant execute on function public.submit_review(text, text, int, text, text, text[]) to anon, authenticated;
grant execute on function public.get_approved_reviews()                            to anon, authenticated;
grant execute on function public.review_link_can_upload(text)                      to anon, authenticated;


-- ---------------------------------------------------------------------
-- 6. Photo storage — public to view, upload only through an open link
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
-- WebP from most phones; JPEG fallback because iPhone Safari can't save WebP
values ('review-photos', 'review-photos', true, 307200, array['image/webp', 'image/jpeg'])
on conflict (id) do nothing;

create policy "customers upload photos for an open review link"
  on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'review-photos'
    and public.review_link_can_upload((storage.foldername(name))[1])
  );

create policy "admins read review photos"
  on storage.objects for select to authenticated
  using (bucket_id = 'review-photos' and (select public.is_admin()));

create policy "admins delete review photos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'review-photos' and (select public.is_admin()));
