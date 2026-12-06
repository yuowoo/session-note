begin;

-- Null ownership + guest=false represents a withdrawn member, with no editing credential.
alter table archive.reviews drop constraint reviews_guest_identity,
  add constraint reviews_guest_identity check (
    (guest and owner is null and guest_hash is not null) or
    (not guest and guest_hash is null and (owner is not null or nickname='탈퇴한 사용자')));
alter table archive.messages alter column owner drop not null,
  add foreign key (sid) references archive.scenarios(id) on delete cascade;
alter table archive.reports alter column reporter drop not null;
alter table archive.comment_audit alter column actor drop not null;
alter table archive.keywords add column former_personal boolean not null default false,
  add check (not former_personal or (owner is null and retired));

-- Requests are private, short-lived and bound to the initiating account and session.
create table archive.withdrawal_requests (
  owner uuid primary key references auth.users on delete cascade,
  token uuid unique not null default gen_random_uuid(),
  initial_session uuid not null, started_at timestamptz not null default clock_timestamp()
);
-- A lost response can be reconciled without keeping an account identifier.
create table archive.withdrawal_receipts (
  token uuid primary key, completed_at timestamptz not null default now()
);
alter table archive.withdrawal_requests enable row level security;
alter table archive.withdrawal_receipts enable row level security;
revoke all on archive.withdrawal_requests,archive.withdrawal_receipts from public,anon,authenticated;

create or replace function archive.member_login() returns boolean language sql stable security definer
set search_path=pg_catalog as $$
 select exists(select from auth.users where id=auth.uid()) and exists(
   select from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a
   where a->>'method' in ('oauth','password'))
$$;

create function public.begin_withdrawal() returns uuid language plpgsql security definer
set search_path=archive,pg_temp as $$
declare u uuid:=member_id(); sid uuid:=(auth.jwt()->>'session_id')::uuid; result uuid;
begin
  if not exists(select from auth.sessions where id=sid and user_id=u and (not_after is null or not_after>now()))
    then raise exception '다시 로그인해 주세요.'; end if;
  if exists(select from profiles where id=u and admin) and not exists(select from profiles where id<>u and admin)
    then raise exception '다른 회원에게 관리자 권한을 부여한 뒤 탈퇴해 주세요.'; end if;
  delete from withdrawal_receipts where completed_at < now()-interval '1 day';
  delete from withdrawal_requests where started_at < now()-interval '10 minutes';
  insert into withdrawal_requests(owner,initial_session) values(u,sid)
    on conflict(owner) do update set token=gen_random_uuid(),initial_session=excluded.initial_session,started_at=clock_timestamp()
    returning token into result;
  return result;
end $$;

create function public.cancel_withdrawal(ticket uuid) returns void language sql security definer
set search_path=archive,pg_temp as $$
  delete from withdrawal_requests where token=ticket and owner=auth.uid()
$$;

create function public.withdrawal_completed(ticket uuid) returns boolean language sql stable security definer
set search_path=archive,pg_temp as $$
  select exists(select from withdrawal_receipts where token=ticket and completed_at>now()-interval '1 day')
$$;

create function public.finish_withdrawal(ticket uuid) returns void language plpgsql security definer
set search_path=archive,pg_temp as $$
declare u uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid; req withdrawal_requests;
begin
  if public.withdrawal_completed(ticket) then return; end if;
  perform member_id();
  perform 1 from auth.users where id=u for update;
  select * into req from withdrawal_requests where owner=u and token=ticket for update;
  if not found or req.started_at<clock_timestamp()-interval '10 minutes' then
    raise exception '요청이 만료되었거나 다른 계정으로 인증했습니다. 다시 시작해 주세요.'; end if;
  if req.initial_session=sid or not exists(select from auth.sessions where id=sid and user_id=u
    and created_at>=req.started_at and (not_after is null or not_after>now()))
    or not exists(select from jsonb_array_elements(auth.jwt()->'amr') a where a->>'method'='oauth'
      and to_timestamp((a->>'timestamp')::double precision)>=date_trunc('second',req.started_at))
    then raise exception '같은 소셜 계정으로 다시 인증해 주세요.'; end if;

  -- Serialize the last-admin check with concurrent changes to profiles.
  lock table profiles in share row exclusive mode;
  if exists(select from profiles where id=u and admin) and not exists(select from profiles where id<>u and admin)
    then raise exception '다른 회원에게 관리자 권한을 부여한 뒤 탈퇴해 주세요.'; end if;
  perform 1 from profiles where id=u for update;
  perform 1 from admissions where owner=u for update;
  update reviews set owner=null,nickname='탈퇴한 사용자' where owner=u;
  update review_comments set owner=null,nickname='탈퇴한 사용자' where owner=u;
  update messages set owner=null where owner=u;
  update reports set reporter=null where reporter=u;
  update comment_reports set reporter=null where reporter=u;
  update comment_audit set actor=null where actor=u;
  update reviews set moderated_by=null where moderated_by=u;
  update keywords set retired=true,former_personal=true,owner=null where owner=u;
  insert into withdrawal_receipts(token) values(ticket);
  delete from auth.users where id=u;
  if not found then raise exception '탈퇴 처리 상태를 다시 확인해 주세요.'; end if;
end $$;
revoke all on function public.cancel_withdrawal(uuid),public.begin_withdrawal(),public.finish_withdrawal(uuid),public.withdrawal_completed(uuid) from public,anon,authenticated;
grant execute on function public.cancel_withdrawal(uuid),public.begin_withdrawal(),public.finish_withdrawal(uuid) to authenticated;
grant execute on function public.withdrawal_completed(uuid) to anon,authenticated;

create or replace function public.room_read(s bigint) returns jsonb language plpgsql stable security definer set search_path=archive_visible,archive,pg_temp as $$begin if not exists(select 1 from admissions where sid=s and owner=member_id()) then return null;end if;return(select coalesce(jsonb_agg(to_jsonb(x) order by id desc),'[]') from(select m.id,coalesce(p.nickname,'탈퇴한 사용자') as nickname,m.body,m.created_at,m.owner=auth.uid() owned from messages m left join profiles p on p.id=m.owner where m.sid=s order by m.id desc limit 100)x);end$$;

create or replace function public.admin_content_detail(kind_in text,item bigint) returns jsonb language plpgsql stable security definer
set search_path=archive,pg_temp as $$
declare data jsonb;
begin perform require_admin();
 case kind_in
 when 'scenario' then select jsonb_build_object('card',to_jsonb(c),'hidden',s.admin_hidden,'reviews',c.review_count,
  'admissions',(select count(*) from admissions where sid=item),'messages',(select count(*) from messages where sid=item),
  'comments',(select count(*) from review_comments cm join reviews rv on rv.id=cm.rid where rv.sid=item))
  into data from cards c join scenarios s using(id) where c.id=item;
 when 'review' then select reported_review_data(item)||jsonb_build_object('hidden',admin_hidden) into data from reviews where id=item;
 when 'message' then select jsonb_build_object('body',m.body,'nickname',coalesce(p.nickname,'탈퇴한 사용자'),'hidden',m.admin_hidden) into data
  from messages m left join profiles p on p.id=m.owner where m.id=item;
 when 'comment' then select jsonb_build_object('body',c.body,'nickname',c.nickname,'hidden',c.admin_hidden,
  'replies',(select count(*) from review_comments where parent_id=item)) into data from review_comments c where c.id=item;
 else raise exception '지원하지 않는 유형입니다.'; end case;
 if data is null then raise exception '이미 삭제된 콘텐츠입니다.'; end if; return data;
end$$;

create or replace function public.scenario_detail(s bigint) returns jsonb language sql stable
security definer set search_path=archive_visible,archive,pg_temp as $$
  select jsonb_build_object('card',to_jsonb(c),'criteria',(
    select coalesce(jsonb_agg(to_jsonb(x) order by position,id),'[]') from (
      select k.*,count(v.score) voters,round(avg(v.score),1) average from criteria k
      left join (select sc.* from scores sc join reviews r on r.id=sc.rid where r.sid=s) v on v.cid=k.id
      where active group by k.id
    ) x),'keywords',(
    select coalesce(jsonb_agg(to_jsonb(x) order by hits desc,id),'[]') from (
      select k.id,k.label,k.icon,k.kind,(k.owner is not null or k.former_personal) as personal,
        not retired and (owner is null or (member_login() and owner=auth.uid())) is true as selectable,
        (select count(*) from selections t join reviews r on r.id=t.rid where t.kid=k.id and r.sid=s) hits
      from keywords k where approved
    ) x where selectable or hits>0))
  from cards c where id=s
$$;
commit;
