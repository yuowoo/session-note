begin;
create or replace function public.finish_withdrawal_by_nickname(ticket uuid, nick text) returns void language plpgsql security definer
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
  if not found or req.started_at<clock_timestamp()-interval '10 minutes' then
    raise exception '요청이 만료되었어요. 다시 시작해 주세요.'; end if;
  if req.initial_session=sid or not exists(select from auth.sessions where id=sid and user_id=u
      and created_at>=req.started_at and (not_after is null or not_after>now()))
    or not exists(select from jsonb_array_elements(auth.jwt()->'amr') a where a->>'method'='password'
      and to_timestamp((a->>'timestamp')::double precision)>=date_trunc('second',req.started_at))
    then raise exception '현재 비밀번호로 다시 인증해 주세요.'; end if;
  if not exists(select from profiles where id=u and lower(btrim(nickname))=lower(btrim(coalesce(nick,'')))) then
    raise exception '닉네임이 일치하지 않아요.'; end if;
  perform erase_member(u,ticket);
end $$;
commit;
