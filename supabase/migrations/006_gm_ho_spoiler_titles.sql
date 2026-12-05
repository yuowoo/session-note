begin;
alter table archive.review_sections add column title text check(length(title)<=100);
create or replace function public.save_review_sections(
 s bigint,r bigint,nick text,side text,heading text,content text,hidden boolean,
 points jsonb,tags bigint[],handout integer,sections text[]
) returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare saved bigint; capacity int;
begin
 select players into capacity from scenarios where id=s for share;
 if handout is not null and (handout not between 1 and capacity or not exists(
  select 1 from classifications c join scenario_tags t on t.id=c.tid where c.sid=s and t.label='은닉 HO'
 )) then raise exception '이 시나리오와 역할에서 선택할 수 없는 HO입니다.'; end if;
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
 case when exists(select 1 from scenarios sc join classifications c on c.sid=sc.id join scenario_tags t on t.id=c.tid where sc.id=r.sid and r.ho<=sc.players and t.label='은닉 HO') then r.ho end ho,
 array(select b.id from review_sections b where b.rid=r.id order by b.position) section_ids,
 case when not r.spoiler then array(select b.title from review_sections b where b.rid=r.id order by b.position) end section_titles,
 r.created_at,r.spoiler,r.guest,coalesce(r.owner=auth.uid(),false) owned,case when not r.spoiler then r.title end title,case when not r.spoiler then r.body end body,(select round(avg(score),1) from scores where rid=r.id) rating,array(select kid from selections where rid=r.id) tags,coalesce((select jsonb_object_agg(cid,score) from scores where rid=r.id),'{}') points from reviews r where (s=r.sid or (s is null and mine)) and (not mine or r.owner=auth.uid()))x$$;
create function public.save_titled_review(s bigint,r bigint,nick text,side text,heading text,content text,hidden boolean,
 points jsonb,tags bigint[],handout integer,sections text[],titles text[])
returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare saved bigint;
begin
 if cardinality(titles) is distinct from cardinality(sections) then raise exception '스포일러 제목과 본문 개수가 다릅니다.'; end if;
 saved:=public.save_review_sections(s,r,nick,side,heading,content,hidden,points,tags,handout,sections);
 update review_sections b set title=nullif(trim(t.title),'') from unnest(titles) with ordinality t(title,n)
 where b.rid=saved and b.position=t.n;
 return saved;
end$$;
revoke all on function public.save_titled_review(bigint,bigint,text,text,text,text,boolean,jsonb,bigint[],integer,text[],text[]) from public,anon;
grant execute on function public.save_titled_review(bigint,bigint,text,text,text,text,boolean,jsonb,bigint[],integer,text[],text[]) to authenticated;
create or replace function public.open_review(r bigint) returns jsonb language sql stable security definer set search_path=archive,pg_temp as $$
 select jsonb_build_object('title',title,'body',body,'section_titles',array(select b.title from review_sections b where b.rid=r order by b.position))
 from reviews where id=r
$$;
commit;
