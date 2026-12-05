begin;
alter table archive.scenarios add column admin_hidden boolean not null default false;
alter table archive.reviews add column admin_hidden boolean not null default false;
alter table archive.messages add column admin_hidden boolean not null default false;
create trigger notify_room_update after update on archive.messages for each row execute function archive.notify_room();

-- Public RPCs use these private projections so guessed IDs, feeds and counts agree.
create schema archive_visible;
revoke all on schema archive_visible from public,anon,authenticated;
create view archive_visible.scenarios as select * from archive.scenarios where not admin_hidden with local check option;
create view archive_visible.reviews as select * from archive.reviews r where not r.admin_hidden
 and exists(select from archive_visible.scenarios where id=r.sid) with local check option;
create view archive_visible.review_sections as select * from archive.review_sections s
 where exists(select from archive_visible.reviews where id=s.rid) with local check option;
create view archive_visible.review_comments as select * from archive.review_comments c
 where exists(select from archive_visible.reviews where id=c.rid) with local check option;
create view archive_visible.messages as select * from archive.messages m where not m.admin_hidden
 and exists(select from archive_visible.scenarios where id=m.sid) with local check option;
create view archive_visible.scenario_covers as select * from archive.scenario_covers c
 where exists(select from archive_visible.scenarios where id=c.sid);
create view archive_visible.admissions as select * from archive.admissions a
 where exists(select from archive_visible.scenarios where id=a.sid) with local check option;
create view archive_visible.cards as
select s.id,s.title,s.system_name,s.players,s.text_min,s.voice_min,s.voice_max,s.writer,s.translation,s.catchphrase,s.links,s.intro,s.art,s.created_at,
 array(select t.label from archive.classifications c join archive.scenario_tags t on t.id=c.tid
       where c.sid=s.id order by t.label) tags,
 (select count(*) from archive_visible.reviews r where r.sid=s.id) review_count,
 (select round(avg(r.overall),1) from archive_visible.reviews r where r.sid=s.id) rating,
 cover.revision as cover_revision,coalesce(s.pl_min,s.players) pl_min,s.one_modes,s.text_max,s.ho_scope
from archive_visible.scenarios s left join archive.scenario_covers cover on cover.sid=s.id;
do $$declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace
 and proname=any(array['catalog','scenario_detail','review_list','review_feed','open_review','open_review_section',
 'review_thread','room_read','can_receive_room','scenario_cover','write_review','remove_review','save_review_comment',
 'remove_review_comment','set_review_like','room_post','room_delete','report_item','report_comment','room_join'])
 loop execute format('alter function %s set search_path=archive_visible,archive,pg_temp',f); end loop;
end$$;

-- Share review text editing with the existing report workflow.
create function archive.change_review(r bigint,decision text,expected jsonb,changes jsonb default null)
returns void language plpgsql security definer set search_path=archive,pg_temp as $$
declare data jsonb; section jsonb; clean_title text; clean_body text;
begin
 perform require_admin();
 perform 1 from reviews where id=r for update;
 data:=reported_review_data(r);
 if data is null then raise exception '삭제된 리뷰입니다.'; end if;
 if data is distinct from expected then raise exception '내용이나 신고가 변경되었습니다. 새로 불러와 확인해 주세요.'; end if;
 if decision='delete' then
   delete from reviews where id=r;
 elsif decision='edit' then
   clean_title:=trim(changes->>'title'); clean_body:=trim(changes->>'body');
   if clean_title is null or length(clean_title) not between 1 and 100 or clean_body is null or length(clean_body) not between 1 and 5000
     or jsonb_typeof(changes->'sections') is distinct from 'array' then raise exception '제목과 본문을 확인해 주세요.'; end if;
   if (select array_agg(elem->>'id' order by ord) from jsonb_array_elements(changes->'sections') with ordinality as t(elem,ord))
      is distinct from (select array_agg(elem->>'id' order by ord) from jsonb_array_elements(data->'sections') with ordinality as t(elem,ord))
     then raise exception '스포일러 항목을 다시 확인해 주세요.'; end if;
   for section in select value from jsonb_array_elements(changes->'sections') loop
     update review_sections set title=nullif(trim(section->>'title'),''),body=trim(section->>'body')
       where rid=r and id=(section->>'id')::bigint;
   end loop;
   update reviews set title=clean_title,body=clean_body,moderated_at=now(),moderated_by=member_id() where id=r;
   update reports set handled_at=now() where rid=r and handled_at is null;
 else raise exception '지원하지 않는 처리입니다.';
 end if;
end $$;

create or replace function public.handle_review_report(r bigint,decision text,expected jsonb,changes jsonb default null)
returns void language plpgsql security definer set search_path=archive,pg_temp as $$
begin
 perform require_admin();
 if expected->>'reports' is null then raise exception '대기 중인 신고가 없습니다.'; end if;
 perform change_review(r,decision,expected,changes);
end$$;

-- One row per content item, including individually hidden items and children of hidden parents.
create view archive.admin_content as
 select 'scenario'::text kind,s.id,s.title label,s.title context,s.admin_hidden hidden from archive.scenarios s
 union all select 'review',r.id,r.title,s.title,r.admin_hidden from archive.reviews r join archive.scenarios s on s.id=r.sid
 union all select 'comment',c.id,coalesce(c.body,'삭제된 댓글'),r.title,c.admin_hidden from archive.review_comments c join archive.reviews r on r.id=c.rid
 union all select 'message',m.id,m.body,s.title,m.admin_hidden from archive.messages m join archive.scenarios s on s.id=m.sid;
create function public.admin_content_list(kind_in text,query_in text default '',before_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path=archive,pg_temp as $$
begin perform require_admin();
 return (select coalesce(jsonb_agg(to_jsonb(q) order by id desc),'[]') from (
 select id,left(label,140) label,context,hidden from admin_content where kind=kind_in and (before_id is null or id<before_id)
 and (id::text=trim(query_in) or strpos(lower(label||' '||context),lower(trim(query_in)))>0) order by id desc limit 31)q);
end$$;
create function public.admin_content_detail(kind_in text,item bigint) returns jsonb language plpgsql stable security definer
set search_path=archive,pg_temp as $$
declare data jsonb;
begin perform require_admin();
 case kind_in
 when 'scenario' then select jsonb_build_object('card',to_jsonb(c),'hidden',s.admin_hidden,'reviews',c.review_count,
  'admissions',(select count(*) from admissions where sid=item),'messages',(select count(*) from messages where sid=item),
  'comments',(select count(*) from review_comments cm join reviews rv on rv.id=cm.rid where rv.sid=item))
  into data from cards c join scenarios s using(id) where c.id=item;
 when 'review' then select reported_review_data(item)||jsonb_build_object('hidden',admin_hidden) into data from reviews where id=item;
 when 'message' then select jsonb_build_object('body',m.body,'nickname',p.nickname,'hidden',m.admin_hidden) into data
  from messages m join profiles p on p.id=m.owner where m.id=item;
 when 'comment' then select jsonb_build_object('body',c.body,'nickname',c.nickname,'hidden',c.admin_hidden,
  'replies',(select count(*) from review_comments where parent_id=item)) into data from review_comments c where c.id=item;
 else raise exception '지원하지 않는 유형입니다.'; end case;
 if data is null then raise exception '이미 삭제된 콘텐츠입니다.'; end if; return data;
end$$;
create function public.admin_content_action(kind_in text,item bigint,action_in text,expected jsonb,changes jsonb default '{}')
returns void language plpgsql security definer set search_path=archive,pg_temp as $$
declare data jsonb; hide boolean:=action_in='hide';
begin perform require_admin();
 case kind_in
 when 'scenario' then perform 1 from scenarios where id=item for update;
 when 'review' then perform 1 from reviews where id=item for update;
 when 'message' then perform 1 from messages where id=item for update;
 when 'comment' then perform 1 from review_comments where id=item for update;
 else raise exception '지원하지 않는 유형입니다.'; end case;
 data:=public.admin_content_detail(kind_in,item);
 if expected is distinct from data then raise exception '내용이 바뀌었습니다. 다시 열어 확인해 주세요.'; end if;
 if kind_in='comment' then
  perform public.moderate_comment(item,action_in,changes->>'body',changes->>'reason',data->>'body');
 elsif action_in in ('hide','restore') then
  if (data->>'hidden')::boolean=hide then raise exception '이미 처리된 상태입니다.'; end if;
  case kind_in when 'scenario' then update scenarios set admin_hidden=hide where id=item;
    when 'review' then update reviews set admin_hidden=hide where id=item;
    when 'message' then update messages set admin_hidden=hide where id=item; end case;
 elsif kind_in='review' and action_in in ('purge','edit') then
  perform change_review(item,case when action_in='purge' then 'delete' else 'edit' end,data-'hidden',changes);
 elsif action_in='purge' and kind_in='scenario' then
  delete from reviews where sid=item;
  delete from admissions where sid=item;
  delete from scenarios where id=item;
 elsif action_in='purge' and kind_in='message' then delete from messages where id=item;
 elsif action_in='edit' and kind_in='message' then update messages set body=trim(changes->>'body') where id=item;
 else raise exception '지원하지 않는 처리입니다.'; end if;
 if action_in in ('hide','edit') and kind_in in ('review','message') then update reports set handled_at=now()
  where handled_at is null and ((kind_in='review' and rid=item) or (kind_in='message' and mid=item)); end if;
end$$;
revoke all on function archive.change_review(bigint,text,jsonb,jsonb),public.admin_content_detail(text,bigint),
 public.admin_content_action(text,bigint,text,jsonb,jsonb),public.admin_content_list(text,text,bigint) from public,anon,authenticated;
grant execute on function public.admin_content_detail(text,bigint),public.admin_content_action(text,bigint,text,jsonb,jsonb),
 public.admin_content_list(text,text,bigint) to authenticated;
commit;
