begin;
drop function public.save_scenario_search(bigint,text,text,text,int,numeric,text,int,text[],text,int,text[],numeric,text);
drop function public.save_scenario_cover(bigint,text,text,text,int,numeric,text,int,text[],text);
drop function public.save_scenario(bigint,text,text,text,int,numeric,text,int,text[]);
drop view archive.cards;

-- Renaming retains every recorded bound without estimating a second modality.
alter table archive.scenarios rename column hours to text_min;
alter table archive.scenarios rename column hours_max to text_max;
alter table archive.scenarios drop column genre,
  add column voice_min numeric check (voice_min > 0 and voice_min <= 1000),
  add column voice_max numeric check (voice_max > 0 and voice_max <= 1000),
  add column writer text check (length(writer) <= 120),
  add column distribution_url text,
  add check (voice_min <= voice_max);
-- Original cross-column CHECK may have a generated table-level name.
do $$declare old_check text; begin
  select conname into strict old_check from pg_constraint
  where conrelid='archive.scenarios'::regclass and contype='c'
    and pg_get_constraintdef(oid) like '%text_max%';
  execute format('alter table archive.scenarios drop constraint %I',old_check);
end$$;
alter table archive.scenarios add check (text_max > 0 and text_max <= 1000 and (text_min is null or text_min <= text_max));

create function archive.http_url_ok(link text) returns boolean
language plpgsql immutable strict set search_path=pg_catalog as $$
declare parts text[]; host text;
begin
  if link ~ '[[:space:][:cntrl:]]' or strpos(link,chr(92))>0 then return false; end if;
  parts := regexp_match(link,'^https?://(?:[^/?#@]+@)?(\[[0-9a-f:.]+\]|[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?)(?::([0-9]{1,5}))?(?:[/?#].*)?$','i');
  if parts is null or parts[2]::int > 65535 then return false; end if;
  host := parts[1];
  if left(host,1)='[' then return family(trim(both '[]' from host)::inet)=6; end if;
  if host ~ '[.]?[0-9]+[.]?$' and split_part(rtrim(host,'.'),'.',-1) ~ '^[0-9]+$' then
    return family(rtrim(host,'.')::inet)=4;
  end if;
  return true;
exception when invalid_text_representation then return false;
end$$;
alter table archive.scenarios add check (archive.http_url_ok(distribution_url));

create function public.save_scenario_info(s bigint,name_in text,system_in text,players_in int,intro_in text,
  art_in int,tags_in text[],image_in text default null,pl_min_in int default null,one_modes_in text[] default '{}',
  voice_min_in numeric default null,voice_max_in numeric default null,text_min_in numeric default null,
  text_max_in numeric default null,writer_in text default null,link_in text default null)
returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare saved bigint; begin
  perform require_admin();
  if length(image_in)>699052 then raise exception '대표 이미지가 너무 큽니다.'; end if;
  if s is null then
    insert into scenarios(title,system_name,players,intro,art,pl_min,one_modes,voice_min,voice_max,text_min,text_max,writer,distribution_url,ho_scope)
    values(name_in,system_in,players_in,intro_in,art_in,pl_min_in,one_modes_in,voice_min_in,voice_max_in,text_min_in,text_max_in,
      nullif(trim(writer_in),''),nullif(trim(link_in),''),case when '은닉 HO'=any(tags_in) then 'has_private' else 'unknown' end)
    returning id into saved;
  else
    update scenarios set title=name_in,system_name=system_in,players=players_in,intro=intro_in,art=art_in,pl_min=pl_min_in,
      one_modes=one_modes_in,voice_min=voice_min_in,voice_max=voice_max_in,text_min=text_min_in,text_max=text_max_in,
      writer=nullif(trim(writer_in),''),distribution_url=nullif(trim(link_in),'')
    where id=s returning id into saved;
    if not found then raise exception '시나리오가 없습니다.'; end if;
  end if;
  insert into scenario_tags(label) select distinct trim(t) from unnest(tags_in)t where trim(t)<>'' on conflict do nothing;
  delete from classifications where sid=saved;
  insert into classifications select saved,id from scenario_tags where label in(select trim(t) from unnest(tags_in)t);
  if image_in='' then delete from scenario_covers where sid=saved;
  elsif image_in is not null then
    insert into scenario_covers(sid,image) values(saved,decode(image_in,'base64'))
    on conflict(sid) do update set image=excluded.image,revision=excluded.revision;
  end if;
  return saved;
end$$;
revoke all on function public.save_scenario_info(bigint,text,text,int,text,int,text[],text,int,text[],numeric,numeric,numeric,numeric,text,text) from public,anon;
grant execute on function public.save_scenario_info(bigint,text,text,int,text,int,text[],text,int,text[],numeric,numeric,numeric,numeric,text,text) to authenticated;
create or replace view archive.cards as
select s.id,s.title,s.system_name,s.players,s.text_min,s.voice_min,s.voice_max,s.writer,s.distribution_url,s.intro,s.art,s.created_at,
 array(select t.label from archive.classifications c join archive.scenario_tags t on t.id=c.tid
       where c.sid=s.id order by t.label) tags,
 (select count(*) from archive.reviews r where r.sid=s.id) review_count,
 (select round(avg(r.overall),1) from archive.reviews r where r.sid=s.id) rating,
 cover.revision as cover_revision,coalesce(s.pl_min,s.players) pl_min,s.one_modes,s.text_max,s.ho_scope
from archive.scenarios s left join archive.scenario_covers cover on cover.sid=s.id;
create or replace function public.write_review(s bigint,r bigint,nick text,side text,heading text,content text,hidden boolean,points jsonb,tags bigint[]) returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare result bigint; is_guest boolean:=not member_login(); old reviews; satisfaction numeric; begin
satisfaction := (points->>'overall')::numeric;
if satisfaction is null then raise exception '전체 만족도를 선택해 주세요.'; end if;
points := points - 'overall';
perform consume('review',10);
if r is not null then select * into old from reviews where id=r and sid=s and owner=auth.uid() for update;if not found then raise exception '본인의 리뷰만 수정할 수 있습니다.';end if;end if;
-- Retain historical zeros only when editing the same previously zero-rated field.
if (satisfaction=0 and old.overall is distinct from 0) or exists(
  select from jsonb_each_text(points) p where p.value::numeric=0
    and not exists(select from scores v where v.rid=r and v.cid=p.key::bigint and v.score=0)
) then raise exception '별점은 0.5점부터 선택할 수 있습니다.'; end if;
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
