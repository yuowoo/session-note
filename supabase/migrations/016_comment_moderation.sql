begin;
alter table archive.review_comments add column admin_hidden boolean not null default false,
  add column admin_edited boolean not null default false,
  add check (not admin_hidden or body is null);

-- The target ID survives a permanent removal. The review FK retains normal review cleanup.
create table archive.comment_reports (
  id bigint generated always as identity primary key,
  rid bigint not null references archive.reviews on delete cascade,
  cid bigint not null, reporter uuid, reason text,
  status text not null default 'pending' check(status in ('pending','dismiss','edit','hide','purge')),
  created_at timestamptz not null default now()
);
create unique index comment_report_pending on archive.comment_reports(cid,reporter) where status='pending';
create index comment_report_target on archive.comment_reports(cid);
create table archive.comment_audit (
  id bigint generated always as identity primary key,
  rid bigint not null references archive.reviews on delete cascade,
  cid bigint not null, actor uuid not null, action text not null
    check(action in ('edit','hide','restore','purge','dismiss')),
  before_body text, after_body text, reason text, created_at timestamptz not null default now()
);
create index comment_audit_target on archive.comment_audit(cid,id desc);
alter table archive.comment_reports enable row level security;
alter table archive.comment_audit enable row level security;
revoke all on archive.comment_reports,archive.comment_audit from public,anon,authenticated;
create policy admin_reports_read on archive.comment_reports for select to authenticated
  using (archive.member_login() and exists(select from archive.profiles where id=auth.uid() and admin));
create policy admin_history_read on archive.comment_audit for select to authenticated
  using (archive.member_login() and exists(select from archive.profiles where id=auth.uid() and admin));

create function public.report_comment(c bigint,reason_in text) returns void language plpgsql
security definer set search_path=archive,pg_temp as $$
declare actor uuid:=member_id(); target review_comments;
begin
  select * into strict target from review_comments where id=c and body is not null for update;
  if target.owner=actor then raise exception '내 댓글은 신고할 수 없습니다.'; end if;
  if nullif(trim(reason_in),'') is null or length(trim(reason_in))>500 then raise exception '신고 사유를 1~500자로 입력해 주세요.'; end if;
  perform consume('report',4);
  insert into comment_reports(rid,cid,reporter,reason) values(target.rid,c,actor,trim(reason_in));
end $$;

create function public.moderate_comment(c bigint,decision text,content text default null,reason_in text default null,
 expected_body text default null) returns void language plpgsql security definer set search_path=archive,pg_temp as $$
declare target review_comments; restored text;
begin
  perform require_admin();
  select * into strict target from review_comments where id=c for update;
  if decision='edit' then
    if target.body is null or target.body is distinct from expected_body then raise exception '댓글이 변경되었습니다. 다시 확인해 주세요.'; end if;
    if nullif(trim(content),'') is null or length(trim(content))>2000 then raise exception '댓글을 1~2000자로 입력해 주세요.'; end if;
    update review_comments set body=trim(content),admin_edited=true where id=c;
  elsif decision='hide' then
    if target.body is null or nullif(trim(reason_in),'') is null or length(trim(reason_in))>500 then raise exception '공개 댓글에 삭제 사유를 1~500자로 입력해 주세요.'; end if;
    update review_comments set body=null,admin_hidden=true where id=c;
  elsif decision='restore' then
    if not target.admin_hidden then raise exception '복구할 수 없는 댓글입니다.'; end if;
    select before_body into strict restored from comment_audit where cid=c and action='hide' order by id desc limit 1;
    update review_comments set body=restored,admin_hidden=false where id=c;
  elsif decision='purge' then
    update review_comments set parent_id=null where parent_id=c;
    delete from review_comments where id=c;
    delete from comment_audit where cid=c;
    update comment_reports set reason=null,reporter=null,status='purge' where cid=c;
  elsif decision='dismiss' then
    if not exists(select from comment_reports where cid=c and status='pending') then raise exception '대기 중인 신고가 없습니다.'; end if;
  else raise exception '지원하지 않는 처리입니다.';
  end if;
  if decision in ('edit','hide','dismiss') then
    update comment_reports set status=decision where cid=c and status='pending';
  end if;
  insert into comment_audit(rid,cid,actor,action,before_body,after_body,reason)
    values(target.rid,c,member_id(),decision,case when decision in ('edit','hide') then target.body end,
      case when decision='edit' then trim(content) end,case when decision='hide' then trim(reason_in) end);
end $$;

create function public.comment_moderation() returns jsonb language plpgsql stable security definer set search_path=archive,pg_temp as $$
begin
 perform require_admin();
 return (select coalesce(jsonb_agg(to_jsonb(x) order by pending desc,cid desc),'[]') from (
  select ids.cid, c.nickname,c.admin_hidden,c.admin_edited,c.body,
    exists(select from comment_reports where cid=ids.cid and status='pending') as pending,
    coalesce((select jsonb_agg(jsonb_build_object('id',id,'reason',reason,'status',status,'created_at',created_at) order by id desc) from comment_reports where cid=ids.cid),'[]') as reports,
    coalesce((select jsonb_agg(jsonb_build_object('action',a.action,'actor',a.actor,'nickname',p.nickname,'created_at',a.created_at,'before_body',a.before_body,'after_body',a.after_body,'reason',a.reason) order by a.id desc)
      from comment_audit a left join profiles p on p.id=a.actor where a.cid=ids.cid),'[]') as history
  from (select cid from comment_reports union select cid from comment_audit) ids left join review_comments c on c.id=ids.cid
 ) x);
end $$;
create or replace function public.review_thread(r bigint,revealed boolean default false) returns jsonb
language plpgsql stable security definer set search_path=archive,pg_temp as $$
begin
  if not exists(select from reviews where id=r and (not spoiler or revealed is true)) then
    raise exception '리뷰를 먼저 열어 주세요.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'admin_hidden',admin_hidden,'admin_edited',admin_edited,'parent',parent_id,'body',body,
    'nickname',case when body is not null then nickname end,'created_at',created_at,
    'owned',body is not null and member_login() and owner is not distinct from auth.uid()) order by c.id),'[]')
    from review_comments c where rid=r and (admin_hidden or body is not null or exists(
      select from review_comments child where child.rid=r and child.parent_id=c.id and (child.body is not null or child.admin_hidden))));
end $$;
revoke all on function public.report_comment(bigint,text),public.moderate_comment(bigint,text,text,text,text),public.comment_moderation() from public,anon,authenticated;
grant execute on function public.report_comment(bigint,text),public.moderate_comment(bigint,text,text,text,text),public.comment_moderation() to authenticated;
commit;
