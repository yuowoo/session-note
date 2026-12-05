begin;
alter table archive.reviews add column overall numeric
  check (overall between 0.5 and 5 and mod(overall,0.5)=0);
-- Keep historical criteria and scores intact, including identically named criteria.
alter table archive.criteria drop constraint criteria_label_key;
update archive.criteria set active=false where active;
create unique index criteria_active_label on archive.criteria(label) where active;
alter table archive.criteria add column kp_only boolean not null default false;
insert into archive.criteria(label,description,position,kp_only) values
('스토리 완성도','이야기의 구성, 개연성, 전개와 결말',0,false),
('행동의 자유도','다양한 행동 선언과 문제 해결 방식의 허용 정도',1,false),
('PC 간 균형','각 PC의 활약 기회와 서사적 비중',2,false),
('게임성','플레이어의 선택이 전개·분기·결과에 미치는 영향',3,false),
('문서 가독성','시나리오 문서의 구성, 정보 배치, 필요한 내용을 찾기 쉬운 정도',4,true);
create or replace view archive.cards as
select s.id,s.title,s.system_name,s.genre,s.players,s.hours,s.intro,s.art,s.created_at,
 array(select t.label from archive.classifications c join archive.scenario_tags t on t.id=c.tid
       where c.sid=s.id order by t.label) tags,
 (select count(*) from archive.reviews r where r.sid=s.id) review_count,
 (select round(avg(r.overall),1) from archive.reviews r where r.sid=s.id) rating,
 cover.revision as cover_revision,coalesce(s.pl_min,s.players) pl_min,s.one_modes,s.hours_max,s.ho_scope
from archive.scenarios s left join archive.scenario_covers cover on cover.sid=s.id;
create or replace function public.review_list(s bigint default null,mine boolean default false) returns jsonb language sql stable security definer set search_path=archive,pg_temp as $$
select coalesce(jsonb_agg(to_jsonb(x) order by id desc),'[]') from (select r.id,r.sid,r.nickname,r.role,
 case when exists(select 1 from scenarios sc where sc.id=r.sid and r.ho<=sc.players and sc.ho_scope in ('public','private','mixed','has_private')) then r.ho end ho,
 array(select b.id from review_sections b where b.rid=r.id order by b.position) section_ids,
 case when not r.spoiler then array(select b.title from review_sections b where b.rid=r.id order by b.position) end section_titles,
 r.created_at,r.spoiler,r.guest,coalesce(r.owner=auth.uid(),false) owned,case when not r.spoiler then r.title end title,case when not r.spoiler then r.body end body,r.overall rating,
 (select jsonb_object_agg(k.label,v.score) from scores v join criteria k on k.id=v.cid where v.rid=r.id and not k.active) legacy_points,array(select kid from selections where rid=r.id) tags,coalesce((select jsonb_object_agg(cid,score) from scores where rid=r.id),'{}') points from reviews r where (s=r.sid or (s is null and mine)) and (not mine or r.owner=auth.uid()))x$$;
create or replace function public.write_review(s bigint,r bigint,nick text,side text,heading text,content text,hidden boolean,points jsonb,tags bigint[]) returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare result bigint; is_guest boolean:=not member_login(); old reviews; satisfaction numeric; begin
satisfaction := (points->>'overall')::numeric;
if satisfaction is null then raise exception '전체 만족도를 선택해 주세요.'; end if;
points := points - 'overall';
perform consume('review',10);
if r is not null then select * into old from reviews where id=r and sid=s and owner=auth.uid() for update;if not found then raise exception '본인의 리뷰만 수정할 수 있습니다.';end if;end if;
if is_guest or old.guest then perform use_guest();else perform member_id();end if;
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
commit;
