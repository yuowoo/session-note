begin;
-- My Page: my review comments and my completer-community posts, newest first.
-- Hidden or deleted items and those under hidden reviews or scenarios are left out.
create function public.my_activity() returns jsonb
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select jsonb_build_object(
    'comments', coalesce((select jsonb_agg(x order by x.id desc) from (
      select c.id, c.rid, r.sid, sc.title scenario, c.parent_id is not null reply, c.body, c.created_at, c.admin_edited,
        case when not r.spoiler then r.title end review_title, r.spoiler review_spoiler, r.nickname review_nickname
      from archive_visible.review_comments c
      join archive_visible.reviews r on r.id=c.rid
      join archive_visible.scenarios sc on sc.id=r.sid
      where c.owner=archive.member_id() and c.body is not null
      order by c.id desc limit 200) x), '[]'),
    'posts', coalesce((select jsonb_agg(x order by x.id desc) from (
      select m.id, m.sid, sc.title scenario, m.category, m.body, m.created_at
      from archive_visible.messages m
      join archive_visible.scenarios sc on sc.id=m.sid
      where m.owner=archive.member_id()
      order by m.id desc limit 200) x), '[]'))
$$;
revoke all on function public.my_activity() from public,anon,authenticated;
grant execute on function public.my_activity() to authenticated;
commit;
