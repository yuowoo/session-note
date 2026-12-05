begin;
alter table archive.scenarios
  alter column hours drop not null,
  add column pl_min integer check(pl_min between 1 and players),
  add column one_modes text[] not null default '{}' check(one_modes <@ array['solo','taiman']::text[]
    and array_position(one_modes,null) is null and (cardinality(one_modes)=0 or coalesce(pl_min,players)=1)),
  add column hours_max numeric check(hours_max is null or (hours is not null and hours_max between hours and 1000)),
  add column ho_scope text not null default 'unknown' check(ho_scope in ('unknown','none','public','private','mixed','has_private'));

-- A hidden HO tag establishes that at least one HO is private.
update archive.scenarios s set ho_scope='has_private' where exists(
 select from archive.classifications c join archive.scenario_tags t on c.tid=t.id
 where c.sid=s.id and t.label='은닉 HO');

create or replace view archive.cards as
select s.id,s.title,s.system_name,s.genre,s.players,s.hours,s.intro,s.art,s.created_at,
 array(select t.label from archive.classifications c join archive.scenario_tags t on t.id=c.tid
       where c.sid=s.id order by t.label) tags,
 (select count(*) from archive.reviews r where r.sid=s.id) review_count,
 (select round(avg(v.score),1) from archive.scores v join archive.reviews r on r.id=v.rid where r.sid=s.id) rating,
 cover.revision as cover_revision,coalesce(s.pl_min,s.players) pl_min,s.one_modes,s.hours_max,s.ho_scope
from archive.scenarios s left join archive.scenario_covers cover on cover.sid=s.id;

create function public.save_scenario_search(s bigint,name_in text,system_in text,genre_in text,
  players_in int,hours_in numeric,intro_in text,art_in int,tags_in text[],image_in text,
  pl_min_in int,one_modes_in text[],hours_max_in numeric,ho_scope_in text)
returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare saved bigint;
begin
  perform require_admin();
  -- Clear dependent bounds inside this transaction before the existing save changes the baseline.
  update scenarios set pl_min=null,one_modes='{}',hours_max=null where id=s;
  saved:=public.save_scenario_cover(s,name_in,system_in,genre_in,players_in,hours_in,intro_in,art_in,tags_in,image_in);
  update scenarios set pl_min=pl_min_in,one_modes=one_modes_in,hours_max=hours_max_in,ho_scope=ho_scope_in where id=saved;
  return saved;
end $$;
revoke all on function public.save_scenario_search(bigint,text,text,text,int,numeric,text,int,text[],text,int,text[],numeric,text) from public,anon;
grant execute on function public.save_scenario_search(bigint,text,text,text,int,numeric,text,int,text[],text,int,text[],numeric,text) to authenticated;
create or replace function public.save_review_sections(
 s bigint,r bigint,nick text,side text,heading text,content text,hidden boolean,
 points jsonb,tags bigint[],handout integer,sections text[]
) returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare saved bigint; capacity int; scope text;
begin
 select players,ho_scope into capacity,scope from scenarios where id=s for share;
 if handout is not null and (handout not between 1 and capacity or scope not in ('public','private','mixed','has_private')) then raise exception '이 시나리오와 역할에서 선택할 수 없는 HO입니다.'; end if;
 saved:=public.write_review(s,r,nick,side,heading,content,hidden,points,tags);
 update reviews set ho=handout where id=saved;
 delete from review_sections where rid=saved;
 insert into review_sections(rid,position,body)
 select saved,n,trim(body) from unnest(sections) with ordinality as part(body,n);
 return saved;
end$$;
revoke all on function public.save_review_sections(bigint,bigint,text,text,text,text,boolean,jsonb,bigint[],integer,text[]) from public,anon;
grant execute on function public.save_review_sections(bigint,bigint,text,text,text,text,boolean,jsonb,bigint[],integer,text[]) to authenticated;
create or replace function public.review_list(s bigint default null,mine boolean default false) returns jsonb language sql stable security definer set search_path=archive,pg_temp as $$
select coalesce(jsonb_agg(to_jsonb(x) order by id desc),'[]') from (select r.id,r.sid,r.nickname,r.role,
 case when exists(select 1 from scenarios sc where sc.id=r.sid and r.ho<=sc.players and sc.ho_scope in ('public','private','mixed','has_private')) then r.ho end ho,
 array(select b.id from review_sections b where b.rid=r.id order by b.position) section_ids,
 case when not r.spoiler then array(select b.title from review_sections b where b.rid=r.id order by b.position) end section_titles,
 r.created_at,r.spoiler,r.guest,coalesce(r.owner=auth.uid(),false) owned,case when not r.spoiler then r.title end title,case when not r.spoiler then r.body end body,(select round(avg(score),1) from scores where rid=r.id) rating,array(select kid from selections where rid=r.id) tags,coalesce((select jsonb_object_agg(cid,score) from scores where rid=r.id),'{}') points from reviews r where (s=r.sid or (s is null and mine)) and (not mine or r.owner=auth.uid()))x$$;
commit;
