begin;
-- 1. Site pages: text that admins edit in place (for now only the credits page, slug 'about').
--    previous keeps the last saved text so one save can be undone.
create table archive.site_pages(
  slug text primary key check (slug ~ '^[a-z][a-z0-9-]{0,30}$'),
  body text not null check (length(body) <= 20000),
  previous text check (length(previous) <= 20000),
  updated_at timestamptz not null default now(),
  updated_by uuid references archive.profiles on delete set null
);
alter table archive.site_pages enable row level security;

insert into archive.site_pages(slug, body) values ('about', $md$## 세션노트는 이런 곳이에요

세션노트는 TRPG 시나리오를 플레이한 사람들이 후기와 키워드로 경험을 남기고, 다음 사람이 시나리오를 고를 때 참고할 수 있도록 만든 **비영리 팬 아카이브**예요.

- 플레이 인원, 시간, 분위기 같은 정보를 한눈에 보고
- 스포일러는 가려 둔 채로 다른 사람의 후기를 읽고
- 완주한 사람들끼리 완주자 커뮤니티에서 이야기를 나눌 수 있어요.

## 저작권 안내

- 각 시나리오의 저작권은 **원작자와 출판사**에 있어요.
- 세션노트는 시나리오 본문이나 핵심 내용을 옮겨 싣지 않고, 플레이 후기와 평가만 다뤄요.
- 광고, 유료 기능, 후원 등 **어떠한 수익도 내지 않아요.**
- 원작자의 권리를 해칠 생각이 없으며, 문제가 되는 부분은 바로 바로잡을게요.

## 게시 중단 요청

원작자나 권리자께서 시나리오 등록이나 관련 리뷰를 내리기를 원하시면 아래 양식으로 알려 주세요. 확인하는 대로 먼저 숨기고, 이후 삭제할게요.

요청하실 때 다음 내용을 적어 주시면 빠르게 처리할 수 있어요.

1. 시나리오 이름
2. 권리자임을 알 수 있는 정보
3. 원하시는 조치 (전체 삭제, 일부 리뷰 숨김 등)

## 오류 제보

버그, 잘못 등록된 시나리오 정보, 불편한 점이 있다면 아래 양식으로 보내 주세요. 부적절한 리뷰나 댓글은 각 글의 ··· 메뉴에서 신고할 수 있어요.$md$);

create function public.site_page(slug_in text) returns jsonb
language sql stable security definer set search_path=archive,pg_temp as $$
  select jsonb_build_object('body', body, 'updated_at', updated_at,
    'can_undo', archive.is_admin() and previous is not null)
  from archive.site_pages where slug = slug_in
$$;

create function public.admin_save_site_page(slug_in text, body_in text) returns jsonb
language plpgsql security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  if body_in is null or length(trim(body_in)) not between 1 and 20000 then
    raise exception '내용을 1~20000자로 입력해 주세요.';
  end if;
  insert into site_pages(slug, body, updated_by) values (slug_in, trim(body_in), auth.uid())
  on conflict (slug) do update set previous = site_pages.body, body = excluded.body,
    updated_at = now(), updated_by = excluded.updated_by
    where site_pages.body is distinct from excluded.body;
  return public.site_page(slug_in);
end $$;

-- Swaps the text with the one saved before it, so undoing twice is a redo.
create function public.admin_undo_site_page(slug_in text) returns jsonb
language plpgsql security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  update site_pages set body = previous, previous = body, updated_at = now(), updated_by = auth.uid()
    where slug = slug_in and previous is not null;
  if not found then raise exception '되돌릴 내용이 없어요.'; end if;
  return public.site_page(slug_in);
end $$;

-- 2. Inquiries sent from the credits page: bug reports, takedown requests, anything else.
--    Anyone may send one (rights holders need no account). contact is optional, seen only by admins,
--    and cleared once the inquiry is closed. A member who sent one sees the answer as a notification.
create table archive.inquiries(
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('bug', 'takedown', 'other')),
  sid bigint references archive.scenarios on delete set null,
  body text not null check (length(body) between 10 and 2000),
  contact text check (length(contact) between 1 and 200),
  owner uuid references archive.profiles on delete set null,
  nickname text,
  answer text check (length(answer) between 1 and 2000),
  answered_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table archive.inquiries enable row level security;
create index inquiries_owner on archive.inquiries(owner) where owner is not null;

create function public.submit_inquiry(kind_in text, sid_in bigint, body_in text, contact_in text default null) returns bigint
language plpgsql security definer set search_path=archive,pg_temp as $$
declare saved bigint; who uuid; nick text;
begin
  if kind_in is null or kind_in not in ('bug', 'takedown', 'other') then raise exception '제보 종류를 골라 주세요.'; end if;
  if body_in is null or length(trim(body_in)) not between 10 and 2000 then raise exception '내용을 10~2000자로 적어 주세요.'; end if;
  if length(trim(coalesce(contact_in, ''))) > 200 then raise exception '연락처는 200자까지 적을 수 있어요.'; end if;
  if member_login() then select id, nickname into who, nick from profiles where id = auth.uid(); end if;
  -- Five an hour per member, or per network address for guests; plus a ceiling for everyone together.
  if not throttle('inquiry:' || coalesce(who::text, client_key()), 5, interval '1 hour')
     or not throttle('inquiry:all', 300, interval '1 hour') then
    raise exception '제보를 너무 자주 보냈어요. 잠시 후 다시 보내 주세요.';
  end if;
  insert into inquiries(kind, sid, body, contact, owner, nickname)
    values (kind_in, (select id from archive_visible.scenarios where id = sid_in), trim(body_in),
      nullif(trim(coalesce(contact_in, '')), ''), who, nick)
    returning id into saved;
  return saved;
end $$;

create function public.admin_inquiries() returns jsonb
language plpgsql stable security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.closed_at is not null, q.id desc), '[]') from (
    select i.id, i.kind, i.sid, s.title scenario, i.body, i.contact, i.owner is not null member, i.nickname,
      i.answer, i.answered_at, i.closed_at, i.created_at
    from inquiries i left join scenarios s on s.id = i.sid
    order by i.closed_at is not null, i.id desc limit 300) q);
end $$;

create function public.admin_inquiry_count() returns integer
language plpgsql stable security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  return (select count(*)::integer from inquiries where closed_at is null);
end $$;

create function public.admin_answer_inquiry(i bigint, answer_in text) returns void
language plpgsql security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  if answer_in is null or length(trim(answer_in)) not between 1 and 2000 then raise exception '답변을 1~2000자로 적어 주세요.'; end if;
  update inquiries set answer = trim(answer_in), answered_at = now() where id = i;
  if not found then raise exception '제보를 찾을 수 없어요.'; end if;
end $$;

create function public.admin_close_inquiry(i bigint, closed boolean) returns void
language plpgsql security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  update inquiries set closed_at = case when closed then now() end,
    contact = case when closed then null else contact end where id = i;
  if not found then raise exception '제보를 찾을 수 없어요.'; end if;
end $$;

create function public.admin_delete_inquiry(i bigint) returns void
language plpgsql security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  delete from inquiries where id = i;
  if not found then raise exception '제보를 찾을 수 없어요.'; end if;
end $$;

-- 3. Notifications gain "inquiry_answer": an admin answered my inquiry (detail = what I sent).
--    The list is now ordered by time, since comment and inquiry ids are separate sequences.
drop function public.my_notifications();
drop function public.notification_count();
drop function archive.notification_items(uuid);

create function archive.notification_items(me uuid)
returns table(id bigint, rid bigint, sid bigint, scenario text, review_title text, kind text,
  actor text, target text, excerpt text, detail text, spoiler boolean, created_at timestamptz)
language sql stable set search_path=archive_visible,archive,pg_temp as $$
  select c.id, c.rid, r.sid, sc.title, case when not r.spoiler then r.title end,
    case when c.parent_id is null then 'comment'
         when p.owner = me and p.body is not null and not p.admin_hidden then 'reply'
         else 'review_reply' end,
    c.nickname,
    case when p.body is not null and not p.admin_hidden then p.nickname end,
    case when c.spoiler then null else left(c.body, 140) end,
    null::text, c.spoiler, c.created_at
  from archive_visible.review_comments c
  join archive_visible.reviews r on r.id = c.rid
  join archive_visible.scenarios sc on sc.id = r.sid
  left join archive_visible.review_comments p on p.id = coalesce(c.reply_to, c.parent_id)
  where c.body is not null and not c.admin_hidden and c.owner is distinct from me
    and (r.owner = me or (p.owner = me and p.body is not null and not p.admin_hidden))
  union all
  select i.id, null, i.sid, s.title, null, 'inquiry_answer', '관리자', null, i.answer, left(i.body, 300), false, i.answered_at
  from archive.inquiries i left join archive_visible.scenarios s on s.id = i.sid
  where i.owner = me and i.answer is not null
$$;
revoke all on function archive.notification_items(uuid) from public,anon,authenticated;

create function public.my_notifications() returns jsonb
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(n) || jsonb_build_object('unread', n.created_at > p.notifications_seen_at)
    order by n.created_at desc, n.id desc), '[]')
  from archive.profiles p
  cross join lateral (select * from archive.notification_items(p.id) order by created_at desc, id desc limit 50) n
  where p.id = archive.member_id()
$$;

create function public.notification_count() returns integer
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select count(*)::integer from archive.profiles p
  cross join lateral archive.notification_items(p.id) n
  where p.id = archive.member_id() and n.created_at > p.notifications_seen_at
$$;

revoke all on function public.site_page(text) from public,anon,authenticated;
revoke all on function public.admin_save_site_page(text,text) from public,anon,authenticated;
revoke all on function public.admin_undo_site_page(text) from public,anon,authenticated;
revoke all on function public.submit_inquiry(text,bigint,text,text) from public,anon,authenticated;
revoke all on function public.admin_inquiries() from public,anon,authenticated;
revoke all on function public.admin_inquiry_count() from public,anon,authenticated;
revoke all on function public.admin_answer_inquiry(bigint,text) from public,anon,authenticated;
revoke all on function public.admin_close_inquiry(bigint,boolean) from public,anon,authenticated;
revoke all on function public.admin_delete_inquiry(bigint) from public,anon,authenticated;
revoke all on function public.my_notifications() from public,anon,authenticated;
revoke all on function public.notification_count() from public,anon,authenticated;
grant execute on function public.site_page(text) to anon,authenticated;
grant execute on function public.submit_inquiry(text,bigint,text,text) to anon,authenticated;
grant execute on function public.admin_save_site_page(text,text) to authenticated;
grant execute on function public.admin_undo_site_page(text) to authenticated;
grant execute on function public.admin_inquiries() to authenticated;
grant execute on function public.admin_inquiry_count() to authenticated;
grant execute on function public.admin_answer_inquiry(bigint,text) to authenticated;
grant execute on function public.admin_close_inquiry(bigint,boolean) to authenticated;
grant execute on function public.admin_delete_inquiry(bigint) to authenticated;
grant execute on function public.my_notifications() to authenticated;
grant execute on function public.notification_count() to authenticated;
commit;
