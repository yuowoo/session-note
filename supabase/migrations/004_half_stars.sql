begin;
set local search_path=archive,public;
drop view archive.cards;
alter table scores drop constraint scores_score_check,
 alter column score type numeric using score::numeric,
 add constraint scores_score_check check(score between 0.5 and 5 and mod(score,0.5)=0);
create view archive.cards as select s.*,array(select t.label from classifications c join scenario_tags t on t.id=c.tid where c.sid=s.id order by t.label) tags,(select count(*) from reviews r where r.sid=s.id) review_count,(select round(avg(v.score),1) from scores v join reviews r on r.id=v.rid where r.sid=s.id) rating from scenarios s;
create or replace function public.write_review(s bigint,r bigint,nick text,side text,heading text,content text,hidden boolean,points jsonb,tags bigint[]) returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare result bigint; is_guest boolean:=not password_login(); old reviews; begin
perform consume('review',10);
if r is not null then select * into old from reviews where id=r and sid=s and owner=auth.uid() for update;if not found then raise exception '본인의 리뷰만 수정할 수 있습니다.';end if;end if;
if is_guest or old.guest then perform use_guest();else perform member_id();end if;
if exists(select 1 from jsonb_object_keys(points) c where not exists(select 1 from criteria where id=c::bigint and active)) or exists(select 1 from unnest(tags)t where not exists(select 1 from keywords where id=t and approved)) then raise exception '유효하지 않은 평가 항목입니다.';end if;
if r is null then insert into reviews(sid,owner,guest,nickname,role,title,body,spoiler) values(s,auth.uid(),is_guest,trim(nick),side,trim(heading),trim(content),hidden) returning id into result;
else result:=r;update reviews set nickname=trim(nick),role=side,title=trim(heading),body=trim(content),spoiler=hidden where id=r;
delete from scores where rid=r and cid in(select id from criteria where active);delete from selections where rid=r;end if;
insert into scores select result,key::bigint,value::numeric from jsonb_each_text(points);
insert into selections select distinct result,t from unnest(tags)t;return result;end$$;
commit;
