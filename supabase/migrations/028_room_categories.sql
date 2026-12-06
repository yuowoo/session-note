begin;
-- Completer-room posts carry a category: general chat, adaptation and running tips, or shared info.
alter table archive.messages add column category text not null default 'general'
  check (category in ('general','tip','info'));

-- The visible projection was created with select *, so it is redefined to pick up the new column.
create or replace view archive_visible.messages as select * from archive.messages m where not m.admin_hidden
 and exists(select from archive_visible.scenarios where id=m.sid) with local check option;

drop function public.room_post(bigint,text);
create function public.room_post(s bigint,content text,category_in text default 'general') returns void
language plpgsql security definer set search_path=archive_visible,archive,pg_temp as $$
begin
  perform consume('message',12);
  insert into messages(sid,owner,body,category) values(s,member_id(),trim(content),coalesce(category_in,'general'));
end$$;
revoke all on function public.room_post(bigint,text,text) from public,anon,authenticated;
grant execute on function public.room_post(bigint,text,text) to authenticated;

-- General chat keeps the latest 100 posts; tips and info stay until deleted.
create or replace function public.room_read(s bigint) returns jsonb language plpgsql stable security definer
set search_path=archive_visible,archive,pg_temp as $$
begin
  if not exists(select 1 from admissions where sid=s and owner=member_id()) then return null; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by id desc),'[]') from (
    (select m.id,coalesce(p.nickname,'탈퇴한 사용자') as nickname,m.body,m.created_at,m.owner=auth.uid() owned,m.category
       from messages m left join profiles p on p.id=m.owner where m.sid=s and m.category='general' order by m.id desc limit 100)
    union all
    (select m.id,coalesce(p.nickname,'탈퇴한 사용자'),m.body,m.created_at,m.owner=auth.uid(),m.category
       from messages m left join profiles p on p.id=m.owner where m.sid=s and m.category<>'general')
  ) x);
end$$;

-- Admin content list shows the category beside the scenario title.
create or replace view archive.admin_content as
 select 'scenario'::text kind,s.id,s.title label,s.title context,s.admin_hidden hidden from archive.scenarios s
 union all select 'review',r.id,r.title,s.title,r.admin_hidden from archive.reviews r join archive.scenarios s on s.id=r.sid
 union all select 'comment',c.id,coalesce(c.body,'삭제된 댓글'),r.title,c.admin_hidden from archive.review_comments c join archive.reviews r on r.id=c.rid
 union all select 'message',m.id,m.body,
   s.title||' · '||case m.category when 'tip' then '개변 공유' when 'info' then '정보' else '일반' end,
   m.admin_hidden from archive.messages m join archive.scenarios s on s.id=m.sid;
commit;
