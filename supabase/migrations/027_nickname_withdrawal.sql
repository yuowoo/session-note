begin;
-- The erase step is shared by the social re-login path and the nickname path below.
create function archive.erase_member(u uuid, ticket uuid) returns void language plpgsql security definer
set search_path=archive,pg_temp as $$
begin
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
revoke all on function archive.erase_member(uuid,uuid) from public,anon,authenticated;

create or replace function public.finish_withdrawal(ticket uuid) returns void language plpgsql security definer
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

  perform erase_member(u,ticket);
end $$;

-- Accounts without a Google or Naver login confirm by typing their nickname again,
-- within ten minutes and from the same session that started the request.
create function public.finish_withdrawal_by_nickname(ticket uuid, nick text) returns void language plpgsql security definer
set search_path=archive,pg_temp as $$
declare u uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid; req withdrawal_requests;
begin
  if public.withdrawal_completed(ticket) then return; end if;
  perform member_id();
  if exists(select from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a where a->>'method'='oauth')
    or not exists(select from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a where a->>'method'='password')
    then raise exception '소셜 계정은 같은 소셜 계정으로 다시 인증해 주세요.'; end if;
  perform 1 from auth.users where id=u for update;
  select * into req from withdrawal_requests where owner=u and token=ticket for update;
  if not found or req.started_at<clock_timestamp()-interval '10 minutes' or req.initial_session<>sid then
    raise exception '요청이 만료되었어요. 다시 시작해 주세요.'; end if;
  if not exists(select from profiles where id=u and lower(btrim(nickname))=lower(btrim(coalesce(nick,'')))) then
    raise exception '닉네임이 일치하지 않아요.'; end if;
  perform erase_member(u,ticket);
end $$;
revoke all on function public.finish_withdrawal_by_nickname(uuid,text) from public,anon,authenticated;
grant execute on function public.finish_withdrawal_by_nickname(uuid,text) to authenticated;
commit;
