-- =====================================================================
-- Gifty Quill — Customer Review System: "Continue with Google"
-- Run ONCE, after 01_schema.sql, in Supabase Dashboard → SQL Editor
--
-- What it adds:
--   * reviews.user_id + reviews.email — filled only when the customer
--     signed in with Google. Email comes from the sign-in itself, so it
--     cannot be faked. It is never returned to the public website.
--   * submit_review() saves them. Customers without sign-in work as before.
-- =====================================================================

alter table public.reviews
  add column user_id uuid references auth.users (id) on delete set null,
  add column email   text;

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
  v_user    uuid := auth.uid();
  v_email   text;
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

  -- Signed-in customer: email from their sign-in (not from the form)
  if v_user is not null then
    v_email := nullif(auth.jwt() ->> 'email', '');
  end if;

  insert into public.reviews (link_id, display_name, rating, body, product,
                              avatar_path, photo_paths, user_id, email)
  values (v_link.id, v_name, p_rating, btrim(p_body), v_link.product,
          p_avatar_path, v_photos, v_user, v_email)
  returning id into v_id;

  update public.review_links set used_at = now() where id = v_link.id;

  return v_id;
end;
$$;

revoke all on function public.submit_review(text, text, int, text, text, text[]) from public, anon, authenticated;
grant execute on function public.submit_review(text, text, int, text, text, text[]) to anon, authenticated;
