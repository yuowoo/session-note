begin;
-- Comments and replies can be marked as spoilers, like reviews.
-- The thread leaves a spoiler comment's text out unless the reader is its author or an admin;
-- other readers fetch one comment's text with open_review_comment when they choose to open it.
alter table archive.review_comments add column spoiler boolean not null default false;

create or replace view archive_visible.review_comments as
  select c.id, c.rid, c.owner, c.parent_id, c.nickname, c.body, c.created_at, c.admin_hidden, c.admin_edited, c.spoiler
  from archive.review_comments c
  where exists(select from archive_visible.reviews where id = c.rid)
  with local check option;

drop function public.save_review_comment(bigint,bigint,bigint,text);
create function public.save_review_comment(r bigint, c bigint, parent bigint, content text, hidden boolean default false)
returns bigint language plpgsql security definer set search_path=archive_visible,archive,pg_temp as $$
declare actor uuid := member_id(); saved bigint;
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
      perform 1 from review_comments where id=parent and rid=r and parent_id is null and body is not null for share;
      if not found then raise exception '이 댓글에는 답글을 달 수 없어요.'; end if;
    end if;
    insert into review_comments(rid,owner,parent_id,nickname,body,spoiler)
      select r,actor,parent,nickname,trim(content),coalesce(hidden,false) from profiles where id=actor returning id into saved;
  end if;
  return saved;
end $$;
revoke all on function public.save_review_comment(bigint,bigint,bigint,text,boolean) from public,anon,authenticated;
grant execute on function public.save_review_comment(bigint,bigint,bigint,text,boolean) to authenticated;

create or replace function public.review_thread(r bigint,revealed boolean default false) returns jsonb
language plpgsql stable security definer set search_path=archive_visible,archive,pg_temp as $$
declare viewer_admin boolean := archive.is_admin();
begin
  if not exists(select from reviews where id=r and (not spoiler or revealed is true)) then
    raise exception '리뷰를 먼저 열어 주세요.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'admin_hidden',admin_hidden,'admin_edited',admin_edited,'parent',parent_id,
    'deleted',body is null,'spoiler',spoiler,
    'body',case when spoiler and not viewer_admin and not (member_login() and owner is not distinct from auth.uid()) then null else body end,
    'nickname',case when body is not null then nickname end,'created_at',created_at,
    'owned',body is not null and member_login() and owner is not distinct from auth.uid()) order by c.id),'[]')
    from review_comments c where rid=r and (admin_hidden or body is not null or exists(
      select from review_comments child where child.rid=r and child.parent_id=c.id and (child.body is not null or child.admin_hidden))));
end $$;

create function public.open_review_comment(c bigint) returns text
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select body from review_comments where id=c
$$;
revoke all on function public.open_review_comment(bigint) from public,anon,authenticated;
grant execute on function public.open_review_comment(bigint) to anon,authenticated;
commit;
