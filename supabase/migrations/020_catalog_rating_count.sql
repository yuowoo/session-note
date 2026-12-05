-- A review written before overall satisfaction was introduced can lack a rating.
create or replace function public.catalog() returns jsonb
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('rating_count', (
    select count(r.overall) from archive_visible.reviews r where r.sid = c.id
  )) order by c.id), '[]') from archive_visible.cards c
$$;
