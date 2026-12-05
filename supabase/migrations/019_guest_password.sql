-- 019: 비회원 리뷰를 이메일 일회용 코드 방식에서 닉네임+비밀번호 방식으로 바꿉니다.
-- 비회원 댓글은 이번 범위가 아닙니다. 회원가입 확인용 이메일 OTP는 Auth 설정이므로 그대로 둡니다.
-- 전체를 한 트랜잭션으로 실행합니다. 중간에 하나라도 실패하면 아무것도 반영되지 않습니다.
begin;

-- 0. 전제 조건 ---------------------------------------------------------------
-- Supabase는 pgcrypto를 extensions 스키마에 기본 설치합니다. 여기서는 설치하지 않고 존재만 확인합니다.
do $$
begin
  if to_regprocedure('extensions.crypt(text,text)') is null
     or to_regprocedure('extensions.gen_salt(text,integer)') is null
     or to_regprocedure('extensions.digest(text,text)') is null then
    raise exception '019: extensions 스키마에 pgcrypto가 필요합니다.';
  end if;
  -- 이메일 방식 비회원 리뷰가 하나라도 있으면 아래 check 제약을 걸 수 없으므로 멈춥니다.
  if exists(select from archive.reviews where guest) then
    raise exception '019: 이메일 인증 비회원 리뷰가 남아 있습니다. 먼저 정리해 주세요.';
  end if;
end $$;

-- 1. 스키마 -----------------------------------------------------------------
-- 비회원 리뷰는 owner가 null이고 bcrypt 해시를 가집니다. 회원 리뷰는 반대입니다.
-- 기존 행은 모두 guest=false, owner not null이므로 not valid 없이 바로 검증됩니다.
alter table archive.reviews
  alter column owner drop not null,
  add column guest_hash text,
  add constraint reviews_guest_identity check (
    (guest and owner is null and guest_hash is not null)
    or (not guest and owner is not null and guest_hash is null));

-- 비회원 요청 제한. auth.uid()가 없으므로 quotas 대신 문자열 키를 씁니다.
-- IP는 원문 대신 SHA-256 해시로만 저장합니다.
create table archive.guest_throttle (
  key text primary key,
  window_start timestamptz not null,
  n int not null
);
alter table archive.guest_throttle enable row level security;
revoke all on archive.guest_throttle from public, anon, authenticated;

-- 닉네임 비교 키: 공백 제거 + 소문자. keywords 중복 검사와 같은 규칙입니다.
create function archive.nick_key(t text) returns text
language sql immutable set search_path = pg_catalog as $$
  select lower(regexp_replace(t, '[[:space:]]', '', 'g'))
$$;
create index profiles_nick_key on archive.profiles (archive.nick_key(nickname));

-- 2. archive_visible 뷰 재생성 -------------------------------------------------
-- 018의 뷰는 select *라서 만들 때의 컬럼으로 고정되어 있습니다. 컬럼을 명시해 다시 만들고 guest_hash는 뺍니다.
-- cascade를 쓰지 않습니다. 예상하지 못한 의존 객체가 있으면 조용히 지우지 않고 여기서 실패합니다.
drop view archive_visible.cards, archive_visible.review_comments,
  archive_visible.review_sections, archive_visible.reviews;

create view archive_visible.reviews as
  select r.id, r.sid, r.owner, r.guest, r.nickname, r.role, r.title, r.body, r.spoiler, r.created_at,
         r.ho, r.overall, r.moderated_at, r.moderated_by, r.admin_hidden
  from archive.reviews r
  where not r.admin_hidden and exists(select from archive_visible.scenarios where id = r.sid)
  with local check option;
create view archive_visible.review_sections as
  select s.id, s.rid, s.position, s.body, s.title
  from archive.review_sections s
  where exists(select from archive_visible.reviews where id = s.rid)
  with local check option;
create view archive_visible.review_comments as
  select c.id, c.rid, c.owner, c.parent_id, c.nickname, c.body, c.created_at, c.admin_hidden, c.admin_edited
  from archive.review_comments c
  where exists(select from archive_visible.reviews where id = c.rid)
  with local check option;
-- 018 정의 그대로입니다(이미 컬럼이 명시되어 있음).
create view archive_visible.cards as
select s.id,s.title,s.system_name,s.players,s.text_min,s.voice_min,s.voice_max,s.writer,s.translation,s.catchphrase,s.links,s.intro,s.art,s.created_at,
 array(select t.label from archive.classifications c join archive.scenario_tags t on t.id=c.tid
       where c.sid=s.id order by t.label) tags,
 (select count(*) from archive_visible.reviews r where r.sid=s.id) review_count,
 (select round(avg(r.overall),1) from archive_visible.reviews r where r.sid=s.id) rating,
 cover.revision as cover_revision,coalesce(s.pl_min,s.players) pl_min,s.one_modes,s.text_max,s.ho_scope
from archive_visible.scenarios s left join archive.scenario_covers cover on cover.sid=s.id;

-- 3. 내부 함수 (archive 스키마: anon/authenticated는 스키마 사용 권한이 없음) -------------
-- 클라이언트 IP 키. x-forwarded-for의 첫 항목은 클라이언트가 위조할 수 있으므로
-- Supabase 프록시가 덧붙이는 마지막 항목을 씁니다. 헤더가 없으면 'unknown' 한 버킷으로 모입니다.
create function archive.client_key() returns text
language sql stable set search_path = pg_catalog as $$
  select encode(extensions.digest(
    coalesce(nullif(btrim(reverse(split_part(reverse(h), ',', 1))), ''), 'unknown'), 'sha256'), 'hex')
  from (select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', '') h) x
$$;

-- 고정 창 카운터. 허용이면 true를 돌려줍니다. 예외를 던지지 않으므로 호출자가 정상 반환하면 카운트가 커밋됩니다.
create function archive.throttle(key_in text, max_calls int, span interval) returns boolean
language plpgsql set search_path = archive, pg_temp as $$
declare hits int;
begin
  if random() < 0.01 then
    delete from guest_throttle where window_start < now() - interval '2 days';
  end if;
  insert into guest_throttle as t values (key_in, now(), 1)
  on conflict (key) do update set
    n = case when t.window_start <= now() - span then 1 else t.n + 1 end,
    window_start = case when t.window_start <= now() - span then now() else t.window_start end
  returning n into hits;
  return hits <= max_calls;
end $$;

-- 비밀번호 확인 시도 제한. 키는 글이 있든 없든 같은 방식으로 만들어지므로 "글 없음"과 구분되지 않습니다.
create function archive.guest_attempt(r bigint) returns void
language plpgsql set search_path = archive, pg_temp as $$
declare by_ip boolean; by_review boolean; by_all boolean;
begin
  by_ip := throttle('try:ip:' || client_key(), 20, interval '10 minutes');
  by_review := throttle('try:review:' || r, 10, interval '10 minutes');
  by_all := throttle('try:all', 500, interval '1 hour');
  if not (by_ip and by_review and by_all) then
    raise exception '요청이 많아요. 잠시 후 다시 시도해 주세요.';
  end if;
end $$;

-- 비밀번호 확인. 글 없음 / 숨김 / 회원 글 / 시나리오 불일치 / 비밀번호 틀림을 모두 false 하나로 돌려줍니다.
-- 글이 없을 때도 bcrypt를 한 번 계산해 응답 시간 차이를 줄입니다.
create function archive.guest_verify(r bigint, pw text, s bigint default null) returns boolean
language plpgsql set search_path = archive, pg_temp as $$
declare h text;
begin
  select v.guest_hash into h from archive.reviews v
   where v.id = r and v.guest and (s is null or v.sid = s)
     and exists(select from archive_visible.reviews w where w.id = v.id)
   for update of v;
  if h is null then
    perform extensions.crypt(coalesce(pw, ''), extensions.gen_salt('bf', 10));
    return false;
  end if;
  return extensions.crypt(coalesce(pw, ''), h) = h;
end $$;

create function archive.guest_new_hash(pw text) returns text
language plpgsql set search_path = archive, pg_temp as $$
begin
  if pw is null or char_length(pw) < 4 or octet_length(pw) > 72 then
    raise exception '비밀번호는 4자 이상, 72바이트 이하로 입력해 주세요.';
  end if;
  return extensions.crypt(pw, extensions.gen_salt('bf', 10));
end $$;

create function archive.guest_nick_ok(nick text) returns void
language plpgsql stable set search_path = archive, pg_temp as $$
begin
  if exists(select from profiles where nick_key(nickname) = nick_key(nick)) then
    raise exception '회원이 사용 중인 닉네임은 비회원 리뷰에 쓸 수 없어요.';
  end if;
end $$;

-- 리뷰 본문·점수·키워드 저장의 공통 부분. 014 write_review에서 인증 부분만 뺐습니다.
-- 호출자가 권한을 확인한 뒤 부릅니다. owner_in이 null이면 비회원 리뷰입니다.
create function archive.save_review_core(owner_in uuid, hash_in text, s bigint, r bigint, nick text, side text,
  heading text, content text, hidden boolean, points jsonb, tags bigint[]) returns bigint
language plpgsql set search_path = archive_visible, archive, pg_temp as $$
declare result bigint; old reviews; satisfaction numeric; is_guest boolean := owner_in is null;
begin
  satisfaction := (points->>'overall')::numeric;
  if satisfaction is null then raise exception '전체 만족도를 선택해 주세요.'; end if;
  points := points - 'overall';
  if r is not null then
    -- 호출자 확인과 별개로 한 번 더 소유 관계를 확인합니다.
    select * into old from reviews where id = r and sid = s and guest = is_guest
      and owner is not distinct from owner_in for update;
    if not found then raise exception '본인의 리뷰만 수정할 수 있습니다.'; end if;
  end if;
  if (satisfaction = 0 and old.overall is distinct from 0) or exists(
    select from jsonb_each_text(points) p where p.value::numeric = 0
      and not exists(select from scores v where v.rid = r and v.cid = p.key::bigint and v.score = 0)
  ) then raise exception '별점은 0.5점부터 선택할 수 있습니다.'; end if;
  perform 1 from keywords where id = any(tags) order by id for share;
  if exists(select 1 from jsonb_object_keys(points) c where not exists(
       select 1 from criteria where id = c::bigint and active and (not kp_only or side = 'KP')))
     or exists(select 1 from unnest(tags) t where not exists(
       select 1 from keywords where id = t and approved
         and (owner is null or (not is_guest and owner = owner_in))
         and (not retired or exists(select from selections prev where prev.rid = r and prev.kid = t)))) then
    raise exception '유효하지 않은 평가 항목입니다.';
  end if;
  if r is null then
    -- 018에서는 뷰의 check option이 숨긴 시나리오에 쓰는 것을 막았습니다. 기본 테이블에 넣으므로 직접 확인합니다.
    if not exists(select from scenarios where id = s) then raise exception '시나리오를 찾을 수 없습니다.'; end if;
    insert into archive.reviews(sid, owner, guest, guest_hash, nickname, role, title, body, spoiler, overall)
      values (s, owner_in, is_guest, hash_in, trim(nick), side, trim(heading), trim(content), hidden, satisfaction)
      returning id into result;
  else
    result := r;
    update reviews set overall = satisfaction, nickname = trim(nick), role = side, title = trim(heading),
      body = trim(content), spoiler = hidden where id = r;
    delete from scores where rid = r and cid in (select id from criteria where active);
    delete from selections where rid = r;
  end if;
  insert into scores select result, key::bigint, value::numeric from jsonb_each_text(points);
  insert into selections select distinct result, t from unnest(tags) t;
  return result;
end $$;

-- HO·부분 스포일러·스포일러 제목 저장. 011 save_review_sections와 006 save_titled_review의 공통 부분입니다.
create function archive.save_review_parts(saved bigint, s bigint, handout integer, sections text[],
  titles text[] default null) returns void
language plpgsql set search_path = archive, pg_temp as $$
declare capacity int; scope text;
begin
  select players, ho_scope into capacity, scope from scenarios where id = s for share;
  if handout is not null and (handout not between 1 and capacity
      or scope not in ('public','private','mixed','has_private')) then
    raise exception '이 시나리오와 역할에서 선택할 수 없는 HO입니다.';
  end if;
  if titles is not null and cardinality(titles) is distinct from cardinality(sections) then
    raise exception '스포일러 제목과 본문 개수가 다릅니다.';
  end if;
  update reviews set ho = handout where id = saved;
  delete from review_sections where rid = saved;
  insert into review_sections(rid, position, body, title)
    select saved, n, trim(body), nullif(trim(titles[n]), '')
    from unnest(sections) with ordinality as part(body, n);
end $$;

revoke all on function archive.nick_key(text), archive.client_key(), archive.throttle(text,int,interval),
  archive.guest_attempt(bigint), archive.guest_verify(bigint,text,bigint), archive.guest_new_hash(text),
  archive.guest_nick_ok(text),
  archive.save_review_core(uuid,text,bigint,bigint,text,text,text,text,boolean,jsonb,bigint[]),
  archive.save_review_parts(bigint,bigint,integer,text[],text[])
  from public, anon, authenticated;

-- 4. 회원 함수: 비회원 분기 제거 ------------------------------------------------
-- create or replace는 grant는 유지하지만 SET 절은 새로 쓴 값으로 바뀝니다.
-- 018에서 지정한 search_path(archive_visible 우선)를 그대로 다시 적습니다.
create or replace function public.write_review(s bigint, r bigint, nick text, side text, heading text, content text,
  hidden boolean, points jsonb, tags bigint[]) returns bigint
language plpgsql security definer set search_path = archive_visible, archive, pg_temp as $$
begin
  perform consume('review', 10);
  perform member_id();
  if r is not null then
    perform 1 from reviews where id = r and sid = s and owner = auth.uid() and not guest for update;
    if not found then raise exception '본인의 리뷰만 수정할 수 있습니다.'; end if;
  end if;
  return archive.save_review_core(auth.uid(), null, s, r, nick, side, heading, content, hidden, points, tags);
end $$;

create or replace function public.remove_review(r bigint) returns void
language plpgsql security definer set search_path = archive_visible, archive, pg_temp as $$
begin
  perform member_id();
  delete from reviews where id = r and owner = auth.uid() and not guest;
  if not found then raise exception '본인의 리뷰만 삭제할 수 있습니다.'; end if;
end $$;

-- 011과 같은 search_path(archive, pg_temp)를 유지합니다. 본문만 공통 함수로 옮겼습니다.
create or replace function public.save_review_sections(
  s bigint, r bigint, nick text, side text, heading text, content text, hidden boolean,
  points jsonb, tags bigint[], handout integer, sections text[]
) returns bigint language plpgsql security definer set search_path = archive, pg_temp as $$
declare saved bigint;
begin
  saved := public.write_review(s, r, nick, side, heading, content, hidden, points, tags);
  perform archive.save_review_parts(saved, s, handout, sections);
  return saved;
end $$;

-- 5. 비회원 RPC ---------------------------------------------------------------
-- 비밀번호가 틀렸거나 글이 없으면 예외 대신 null/false를 돌려줍니다.
-- 예외를 던지면 시도 횟수 증가까지 롤백되어 대입 공격 제한이 동작하지 않기 때문입니다.
-- 프런트엔드는 null/false를 "비밀번호가 맞지 않거나 글을 찾을 수 없어요." 한 문구로 보여줍니다.
create function public.guest_save_review(s bigint, r bigint, nick text, pw text, side text, heading text,
  content text, hidden boolean, points jsonb, tags bigint[], handout integer, sections text[], titles text[])
returns bigint language plpgsql security definer set search_path = archive_visible, archive, pg_temp as $$
declare saved bigint; hash text; ok_ip boolean; ok_hour boolean; ok_day boolean;
begin
  if r is null then
    -- IP 제한은 우회될 수 있으므로 IP와 무관한 전체 상한을 함께 둡니다.
    ok_ip := throttle('new:ip:' || client_key(), 5, interval '1 hour');
    ok_hour := throttle('new:all:hour', 60, interval '1 hour');
    ok_day := throttle('new:all:day', 300, interval '1 day');
    if not (ok_ip and ok_hour and ok_day) then
      raise exception '요청이 많아요. 잠시 후 다시 시도해 주세요.';
    end if;
    hash := guest_new_hash(pw);
  else
    perform guest_attempt(r);
    if not guest_verify(r, pw, s) then return null; end if;
  end if;
  perform guest_nick_ok(nick);
  saved := save_review_core(null, hash, s, r, nick, side, heading, content, hidden, points, tags);
  perform save_review_parts(saved, s, handout, sections, titles);
  return saved;
end $$;

create function public.guest_check_review(r bigint, pw text) returns boolean
language plpgsql security definer set search_path = archive_visible, archive, pg_temp as $$
begin
  perform guest_attempt(r);
  return guest_verify(r, pw);
end $$;

create function public.guest_remove_review(r bigint, pw text) returns boolean
language plpgsql security definer set search_path = archive_visible, archive, pg_temp as $$
begin
  perform guest_attempt(r);
  if not guest_verify(r, pw) then return false; end if;
  delete from archive.reviews where id = r;
  return true;
end $$;

revoke all on function
  public.guest_save_review(bigint,bigint,text,text,text,text,text,boolean,jsonb,bigint[],integer,text[],text[]),
  public.guest_check_review(bigint,text), public.guest_remove_review(bigint,text)
  from public, anon, authenticated;
grant execute on function
  public.guest_save_review(bigint,bigint,text,text,text,text,text,boolean,jsonb,bigint[],integer,text[],text[]),
  public.guest_check_review(bigint,text), public.guest_remove_review(bigint,text)
  to anon, authenticated;

-- 6. 이메일 비회원 방식 제거 -----------------------------------------------------
drop function archive.use_guest();
drop table archive.otp_uses;

-- 7. 보안 설정 자체 검증 --------------------------------------------------------
-- 다시 만든 뷰를, 018에서 함께 만들었고 이번에 건드리지 않은 형제 뷰와 비교합니다.
--   권한(relacl)과 소유자: scenarios와 같아야 함
--   reloptions(check_option, security_invoker, security_barrier): check option 뷰는 messages, cards는 scenario_covers와 같아야 함
do $$
declare v record; ref_acl aclitem[]; ref_owner oid; ref_checked text[]; ref_plain text[];
begin
  select relacl, relowner into ref_acl, ref_owner from pg_class where oid = 'archive_visible.scenarios'::regclass;
  select reloptions into ref_checked from pg_class where oid = 'archive_visible.messages'::regclass;
  select reloptions into ref_plain from pg_class where oid = 'archive_visible.scenario_covers'::regclass;
  for v in select c.relname, c.relacl, c.relowner, c.reloptions from pg_class c
           where c.relnamespace = 'archive_visible'::regnamespace
             and c.relname in ('reviews','review_sections','review_comments','cards') loop
    if v.relacl is distinct from ref_acl then raise exception '019: % 권한이 기존과 다릅니다: %', v.relname, v.relacl; end if;
    if v.relowner <> ref_owner then raise exception '019: % 소유자가 기존과 다릅니다.', v.relname; end if;
    if v.reloptions is distinct from (case when v.relname = 'cards' then ref_plain else ref_checked end) then
      raise exception '019: % 뷰 옵션이 기존과 다릅니다: %', v.relname, v.reloptions;
    end if;
  end loop;
  if (select count(*) from pg_class where relnamespace = 'archive_visible'::regnamespace
      and relname in ('reviews','review_sections','review_comments','cards')) <> 4 then
    raise exception '019: 다시 만든 뷰 수가 맞지 않습니다.';
  end if;
  if exists(select from pg_attribute where attname = 'guest_hash' and not attisdropped
            and attrelid in (select oid from pg_class where relnamespace = 'archive_visible'::regnamespace)) then
    raise exception '019: archive_visible에 guest_hash가 노출됩니다.';
  end if;
  if has_schema_privilege('anon', 'archive_visible', 'USAGE')
     or has_schema_privilege('authenticated', 'archive_visible', 'USAGE') then
    raise exception '019: archive_visible 스키마 권한이 열려 있습니다.';
  end if;
end $$;

commit;
