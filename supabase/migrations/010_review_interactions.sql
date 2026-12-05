begin;
create table archive.review_likes (
  rid bigint not null references archive.reviews on delete cascade,
  owner uuid not null references archive.profiles on delete cascade,
  primary key (rid, owner)
);
create table archive.review_comments (
  id bigint generated always as identity primary key,
  rid bigint not null references archive.reviews on delete cascade,
  owner uuid references archive.profiles on delete set null,
  parent_id bigint,
  nickname text not null,
  body text check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  unique (rid,id),
  foreign key (rid,parent_id) references archive.review_comments(rid,id)
);
create index review_comment_thread on archive.review_comments(rid,parent_id,id);
alter table archive.review_likes enable row level security;
alter table archive.review_comments enable row level security;
revoke all on archive.review_comments,archive.review_likes from public,anon,authenticated;
create policy own_like on archive.review_likes for all to authenticated
  using (owner=auth.uid() and archive.member_login())
  with check (owner=auth.uid() and archive.member_login());
create policy own_comment on archive.review_comments for all to authenticated
  using (owner=auth.uid() and archive.member_login())
  with check (owner=auth.uid() and archive.member_login());

create function archive.review_activity(r bigint) returns jsonb language sql stable
set search_path=archive,pg_temp as $$
  select jsonb_build_object(
    'likes',(select count(*) from review_likes where rid=r),
    'liked',member_login() and exists(select from review_likes where rid=r and owner=auth.uid()),
    'comments',(select count(*) from review_comments where rid=r and body is not null))
$$;
create function public.review_feed(s bigint,mine boolean default false) returns jsonb
language sql stable security definer set search_path=archive,pg_temp as $$
  select coalesce(jsonb_agg(item || review_activity((item->>'id')::bigint) order by position),'[]')
  from jsonb_array_elements(public.review_list(s,mine)) with ordinality as rows(item,position)
$$;
create function public.set_review_like(r bigint,wanted boolean) returns jsonb
language plpgsql security definer set search_path=archive,pg_temp as $$
declare actor uuid := member_id();
begin
  perform 1 from reviews where id=r for update;
  if not found then raise exception '리뷰를 찾을 수 없어요.'; end if;
  if wanted then
    insert into review_likes values(r,actor) on conflict do nothing;
  else
    delete from review_likes where rid=r and owner=actor;
  end if;
  return review_activity(r);
end $$;

create function public.review_thread(r bigint,revealed boolean default false) returns jsonb
language plpgsql stable security definer set search_path=archive,pg_temp as $$
begin
  if not exists(select from reviews where id=r and (not spoiler or revealed is true)) then
    raise exception '리뷰를 먼저 열어 주세요.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'parent',parent_id,'body',body,
    'nickname',case when body is not null then nickname end,'created_at',created_at,
    'owned',body is not null and member_login() and owner is not distinct from auth.uid()) order by c.id),'[]')
    from review_comments c where rid=r and (body is not null or exists(
      select from review_comments child where child.rid=r and child.parent_id=c.id and child.body is not null)));
end $$;
create function public.save_review_comment(r bigint,c bigint,parent bigint,content text)
returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare actor uuid := member_id(); saved bigint;
begin
  if content is null or length(trim(content)) not between 1 and 2000 then
    raise exception '댓글을 1~2000자로 입력해 주세요.';
  end if;
  if c is not null then
    update review_comments set body=trim(content)
      where id=c and rid=r and owner=actor and body is not null returning id into saved;
    if not found then raise exception '본인의 댓글만 수정할 수 있어요.'; end if;
  else
    if parent is not null then
      perform 1 from review_comments where id=parent and rid=r and parent_id is null and body is not null for share;
      if not found then raise exception '이 댓글에는 답글을 달 수 없어요.'; end if;
    end if;
    insert into review_comments(rid,owner,parent_id,nickname,body)
      select r,actor,parent,nickname,trim(content) from profiles where id=actor returning id into saved;
  end if;
  return saved;
end $$;
create function public.remove_review_comment(r bigint,c bigint) returns void
language plpgsql security definer set search_path=archive,pg_temp as $$
begin
  update review_comments set body=null where id=c and rid=r and owner=member_id() and body is not null;
  if not found then raise exception '본인의 댓글만 삭제할 수 있어요.'; end if;
end $$;
revoke all on function public.review_feed(bigint,boolean),public.review_thread(bigint,boolean),
 public.set_review_like(bigint,boolean),public.save_review_comment(bigint,bigint,bigint,text),
 public.remove_review_comment(bigint,bigint) from public,anon,authenticated;
grant execute on function public.review_feed(bigint,boolean),public.review_thread(bigint,boolean) to anon,authenticated;
grant execute on function public.set_review_like(bigint,boolean),public.save_review_comment(bigint,bigint,bigint,text),
 public.remove_review_comment(bigint,bigint) to authenticated;
commit;
