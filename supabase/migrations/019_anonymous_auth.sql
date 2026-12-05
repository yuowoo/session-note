begin;
create function archive.anonymous_login() returns boolean language sql stable set search_path=pg_catalog as $$
 select auth.uid() is not null and auth.jwt()->>'is_anonymous'='true'
$$;
create or replace function archive.member_login() returns boolean language sql stable set search_path=pg_catalog as $$
 select auth.uid() is not null and not coalesce(archive.anonymous_login(),false)
 and exists(select from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]')) a where a->>'method' in ('password','oauth'))
$$;
create table archive.guest_identities (
 owner uuid primary key references auth.users(id),
 code text unique not null
);
alter table archive.guest_identities enable row level security;
revoke all on archive.guest_identities from public,anon,authenticated;
create or replace function archive.use_guest() returns void language plpgsql set search_path=archive,pg_temp as $$
begin
 if anonymous_login() is not true then raise exception '비회원으로 작성을 선택해 주세요.'; end if;
 loop
   if exists(select from guest_identities where owner=auth.uid()) then return; end if;
   insert into guest_identities values(auth.uid(),upper(left(gen_random_uuid()::text,8))) on conflict do nothing;
   if found then return; end if;
 end loop;
end $$;
-- Legacy email reviews retain their original owner and have no anonymous identity.
create function archive.owns_review(actor uuid, guest_post boolean) returns boolean language sql stable security definer
 set search_path=archive,pg_temp as $$
 select coalesce(actor=auth.uid() and (
 (guest_post and anonymous_login() and exists(select from guest_identities where owner=actor)) or
 (member_login() and (not guest_post or not exists(select from guest_identities where owner=actor)))),false)
$$;
drop policy own_review on archive.reviews;
create policy own_review on archive.reviews for all to authenticated using(archive.owns_review(owner,guest))
 with check(archive.owns_review(owner,guest));
alter table archive.review_comments add column guest_owner uuid references archive.guest_identities(owner),
 add constraint single_comment_owner check (owner is null or guest_owner is null);
create or replace view archive_visible.review_comments as select * from archive.review_comments c
 where exists(select from archive_visible.reviews where id=c.rid) with local check option;
drop policy own_comment on archive.review_comments;
create policy own_comment on archive.review_comments for all to authenticated
 using ((archive.member_login() and owner=auth.uid()) or (archive.anonymous_login() and guest_owner=auth.uid()))
 with check ((archive.member_login() and owner=auth.uid()) or (archive.anonymous_login() and guest_owner=auth.uid()));
create or replace function public.write_review(s bigint,r bigint,nick text,side text,heading text,content text,hidden boolean,points jsonb,tags bigint[]) returns bigint language plpgsql security definer set search_path=archive_visible,archive,pg_temp as $$
declare result bigint; is_guest boolean:=not member_login(); old reviews; satisfaction numeric; begin
satisfaction := (points->>'overall')::numeric;
if satisfaction is null then raise exception '전체 만족도를 선택해 주세요.'; end if;
points := points - 'overall';
perform consume('review',10);
if r is not null then select * into old from reviews where id=r and sid=s and archive.owns_review(owner,guest) for update;if not found then raise exception '본인의 리뷰만 수정할 수 있습니다.';end if;end if;
-- Retain historical zeros only when editing the same previously zero-rated field.
if (satisfaction=0 and old.overall is distinct from 0) or exists(
  select from jsonb_each_text(points) p where p.value::numeric=0
    and not exists(select from scores v where v.rid=r and v.cid=p.key::bigint and v.score=0)
) then raise exception '별점은 0.5점부터 선택할 수 있습니다.'; end if;
if is_guest then perform use_guest();else perform member_id();end if;
-- Serialize tag edits and selection checks. A retired tag can be kept only on its original review.
perform 1 from keywords where id=any(tags) order by id for share;
if exists(select 1 from jsonb_object_keys(points) c where not exists(select 1 from criteria where id=c::bigint and active and (not kp_only or side='KP'))) or exists(select 1 from unnest(tags)t where not exists(select 1 from keywords where id=t and approved
  and (owner is null or (not is_guest and owner=auth.uid()))
  and (not retired or exists(select from selections prev where prev.rid=r and prev.kid=t)))) then raise exception '유효하지 않은 평가 항목입니다.';end if;
if r is null then insert into reviews(sid,owner,guest,nickname,role,title,body,spoiler,overall) values(s,auth.uid(),is_guest,trim(nick),side,trim(heading),trim(content),hidden,satisfaction) returning id into result;
else result:=r;update reviews set overall=satisfaction,nickname=trim(nick),role=side,title=trim(heading),body=trim(content),spoiler=hidden where id=r;
delete from scores where rid=r and cid in(select id from criteria where active);delete from selections where rid=r;end if;
insert into scores select result,key::bigint,value::numeric from jsonb_each_text(points);
insert into selections select distinct result,t from unnest(tags)t;return result;end$$;
create or replace function public.review_list(s bigint default null,mine boolean default false) returns jsonb language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
select coalesce(jsonb_agg(to_jsonb(x) order by id desc),'[]') from (select r.id,r.sid,r.nickname,r.role,
 case when exists(select 1 from scenarios sc where sc.id=r.sid and r.ho<=sc.players and sc.ho_scope in ('public','private','mixed','has_private')) then r.ho end ho,
 array(select b.id from review_sections b where b.rid=r.id order by b.position) section_ids,
 case when not r.spoiler then array(select b.title from review_sections b where b.rid=r.id order by b.position) end section_titles,
 r.created_at,r.spoiler,r.guest,(select code from guest_identities where r.guest and owner=r.owner) guest_code,owns_review(r.owner,r.guest) owned,case when not r.spoiler then r.title end title,case when not r.spoiler then r.body end body,r.overall rating,
 (select jsonb_object_agg(k.label,v.score) from scores v join criteria k on k.id=v.cid where v.rid=r.id and not k.active) legacy_points,array(select kid from selections where rid=r.id) tags,coalesce((select jsonb_object_agg(cid,score) from scores where rid=r.id),'{}') points from reviews r where (s=r.sid or (s is null and mine)) and (not mine or owns_review(r.owner,r.guest)))x$$;

create or replace function public.remove_review(r bigint) returns void language plpgsql security definer
set search_path=archive_visible,archive,pg_temp as $$
begin
 delete from reviews where id=r and owns_review(owner,guest);
 if not found then raise exception '본인의 리뷰만 삭제할 수 있습니다.'; end if;
end $$;
create or replace function public.review_thread(r bigint,revealed boolean default false) returns jsonb
language plpgsql stable security definer set search_path=archive_visible,archive,pg_temp as $$
begin
  if not exists(select from reviews where id=r and (not spoiler or revealed is true)) then
    raise exception '리뷰를 먼저 열어 주세요.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'admin_hidden',admin_hidden,'admin_edited',admin_edited,'parent',parent_id,'body',body,
    'nickname',case when body is not null then nickname end,'guest_code',case when body is not null then (select code from guest_identities where owner=c.guest_owner) end,'created_at',created_at,
    'owned',body is not null and coalesce((member_login() and owner=auth.uid()) or (anonymous_login() and guest_owner=auth.uid()),false)) order by c.id),'[]')
    from review_comments c where rid=r and (admin_hidden or body is not null or exists(
      select from review_comments child where child.rid=r and child.parent_id=c.id and (child.body is not null or child.admin_hidden))));
end $$;

-- Keep the original four-argument member RPC for older deployed clients.
create function public.save_guest_comment(r bigint,c bigint,parent bigint,content text,nick text)
returns bigint language plpgsql security definer set search_path=archive_visible,archive,pg_temp as $$
declare saved bigint;
begin
 perform use_guest();
 if nick is null or length(trim(nick)) not between 1 and 30 or content is null or length(trim(content)) not between 1 and 2000 then
  raise exception '닉네임(1~30자)과 댓글(1~2000자)을 입력해 주세요.';
 end if;
 perform consume('guest_comment',8);
 if c is null then
  if parent is not null then
   perform 1 from review_comments where id=parent and rid=r and parent_id is null and body is not null for share;
   if not found then raise exception '이 댓글에는 답글을 달 수 없어요.'; end if;
  end if;
  insert into review_comments(rid,guest_owner,parent_id,nickname,body) values(r,auth.uid(),parent,trim(nick),trim(content)) returning id into saved;
 else
  update review_comments set body=trim(content),nickname=trim(nick) where id=c and rid=r and guest_owner=auth.uid() and body is not null returning id into saved;
  if not found then raise exception '본인의 댓글만 수정할 수 있어요.'; end if;
 end if;
 return saved;
end $$;
create or replace function public.remove_review_comment(r bigint,c bigint) returns void
language plpgsql security definer set search_path=archive_visible,archive,pg_temp as $$
begin
 update review_comments set body=null where id=c and rid=r and body is not null and
 ((member_login() and owner=auth.uid()) or (anonymous_login() and guest_owner=auth.uid()));
 if not found then raise exception '본인의 댓글만 삭제할 수 있어요.'; end if;
end $$;
revoke all on function public.save_guest_comment(bigint,bigint,bigint,text,text),archive.use_guest(),
 archive.owns_review(uuid,boolean),archive.anonymous_login() from public,anon,authenticated;
grant execute on function archive.anonymous_login(),archive.owns_review(uuid,boolean) to authenticated;
grant execute on function public.save_guest_comment(bigint,bigint,bigint,text,text) to authenticated;
commit;
