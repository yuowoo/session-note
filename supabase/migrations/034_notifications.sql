begin;
-- Replies to replies, the way blog comments do it: the thread stays one level deep (parent_id is still the
-- top-level comment) and reply_to remembers which reply was answered, so it can show "@nickname".
alter table archive.review_comments add column reply_to bigint references archive.review_comments(id) on delete set null;

create or replace view archive_visible.review_comments as
  select c.id, c.rid, c.owner, c.parent_id, c.nickname, c.body, c.created_at, c.admin_hidden, c.admin_edited, c.spoiler, c.reply_to
  from archive.review_comments c
  where exists(select from archive_visible.reviews where id = c.rid)
  with local check option;

-- parent may now be a reply: the new reply goes under that reply's top-level comment and points back at it.
create or replace function public.save_review_comment(r bigint, c bigint, parent bigint, content text, hidden boolean default false)
returns bigint language plpgsql security definer set search_path=archive_visible,archive,pg_temp as $$
declare actor uuid := member_id(); saved bigint; top bigint; answered bigint;
begin
  if content is null or length(trim(content)) not between 1 and 2000 then
    raise exception '댓글을 1~2000자로 입력해 주세요.';
  end if;
  if c is not null then
    update review_comments set body=trim(content), spoiler=coalesce(hidden,false)
      where id=c and rid=r and owner=actor and body is not null returning id into saved;
    if not found then raise exception '본인의 댓글만 수정할 수 있어요.'; end if;
  else
    if parent is not null then
      select coalesce(parent_id, id), case when parent_id is not null then id end into top, answered
        from review_comments where id=parent and rid=r and body is not null for share;
      if not found then raise exception '이 댓글에는 답글을 달 수 없어요.'; end if;
    end if;
    insert into review_comments(rid,owner,parent_id,reply_to,nickname,body,spoiler)
      select r,actor,top,answered,nickname,trim(content),coalesce(hidden,false) from profiles where id=actor returning id into saved;
  end if;
  return saved;
end $$;

-- The thread also says whom a reply answered (reply_to_nickname is null once that reply is gone).
create or replace function public.review_thread(r bigint,revealed boolean default false) returns jsonb
language plpgsql stable security definer set search_path=archive_visible,archive,pg_temp as $$
declare viewer_admin boolean := archive.is_admin();
begin
  if not exists(select from reviews where id=r and (not spoiler or revealed is true)) then
    raise exception '리뷰를 먼저 열어 주세요.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'admin_hidden',c.admin_hidden,'admin_edited',c.admin_edited,'parent',c.parent_id,
    'deleted',c.body is null,'spoiler',c.spoiler,
    'body',case when c.spoiler and not viewer_admin and not (member_login() and c.owner is not distinct from auth.uid()) then null else c.body end,
    'nickname',case when c.body is not null then c.nickname end,'created_at',c.created_at,
    'reply_to',c.reply_to,'reply_to_nickname',case when t.body is not null then t.nickname end,
    'owned',c.body is not null and member_login() and c.owner is not distinct from auth.uid()) order by c.id),'[]')
    from review_comments c left join review_comments t on t.id=c.reply_to
    where c.rid=r and (c.admin_hidden or c.body is not null or exists(
      select from review_comments child where child.rid=r and child.parent_id=c.id and (child.body is not null or child.admin_hidden))));
end $$;

-- Notifications for members, worked out from comments rather than stored:
--   comment       someone commented on my review
--   reply         someone replied to my comment or my reply
--   review_reply  someone replied to another person's comment or reply on my review (target = that person, null if gone)
-- A reply to my own comment on my own review counts once, as "reply". My own comments never notify me.
-- Deleted or admin-hidden comments, and those under hidden reviews or scenarios, are left out.
-- Anything newer than profiles.notifications_seen_at is new; opening the list moves that time forward.
alter table archive.profiles add column notifications_seen_at timestamptz not null default now();

create function archive.notification_items(me uuid)
returns table(id bigint, rid bigint, sid bigint, scenario text, review_title text, kind text,
  actor text, target text, excerpt text, spoiler boolean, created_at timestamptz)
language sql stable set search_path=archive_visible,archive,pg_temp as $$
  select c.id, c.rid, r.sid, sc.title, case when not r.spoiler then r.title end,
    case when c.parent_id is null then 'comment'
         when p.owner = me and p.body is not null and not p.admin_hidden then 'reply'
         else 'review_reply' end,
    c.nickname,
    case when p.body is not null and not p.admin_hidden then p.nickname end,
    case when c.spoiler then null else left(c.body, 140) end,
    c.spoiler, c.created_at
  from archive_visible.review_comments c
  join archive_visible.reviews r on r.id = c.rid
  join archive_visible.scenarios sc on sc.id = r.sid
  left join archive_visible.review_comments p on p.id = coalesce(c.reply_to, c.parent_id)
  where c.body is not null and not c.admin_hidden and c.owner is distinct from me
    and (r.owner = me or (p.owner = me and p.body is not null and not p.admin_hidden))
$$;
revoke all on function archive.notification_items(uuid) from public,anon,authenticated;

create function public.my_notifications() returns jsonb
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(n) || jsonb_build_object('unread', n.created_at > p.notifications_seen_at)
    order by n.id desc), '[]')
  from archive.profiles p
  cross join lateral (select * from archive.notification_items(p.id) order by id desc limit 50) n
  where p.id = archive.member_id()
$$;

create function public.notification_count() returns integer
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select count(*)::integer from archive.profiles p
  cross join lateral archive.notification_items(p.id) n
  where p.id = archive.member_id() and n.created_at > p.notifications_seen_at
$$;

create function public.mark_notifications_seen() returns void
language sql security definer set search_path=archive_visible,archive,pg_temp as $$
  update archive.profiles set notifications_seen_at = now() where id = archive.member_id()
$$;

revoke all on function public.my_notifications() from public,anon,authenticated;
revoke all on function public.notification_count() from public,anon,authenticated;
revoke all on function public.mark_notifications_seen() from public,anon,authenticated;
grant execute on function public.my_notifications() to authenticated;
grant execute on function public.notification_count() to authenticated;
grant execute on function public.mark_notifications_seen() to authenticated;
commit;
