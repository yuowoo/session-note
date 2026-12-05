begin;
create function archive.valid_scenario_links(items jsonb) returns boolean
language plpgsql immutable strict set search_path=archive,pg_temp as $$
begin
  if jsonb_typeof(items) <> 'array' then return false; end if;
  return not exists (
    select from jsonb_array_elements(items) item
    where jsonb_typeof(item->'name') is distinct from 'string'
       or jsonb_typeof(item->'url') is distinct from 'string'
       or trim(item->>'name')=''
       or not http_url_ok(item->>'url')
  );
end$$;
alter table archive.scenarios
  add column translation text,
  add column catchphrase text check(catchphrase !~ '[[:cntrl:]]'),
  add column links jsonb not null default '[]' check (archive.valid_scenario_links(links));
update archive.scenarios set links=jsonb_build_array(jsonb_build_object('name','원본 배포 페이지','url',distribution_url))
where distribution_url is not null;
drop view archive.cards;
drop function public.save_scenario_info(bigint,text,text,int,text,int,text[],text,int,text[],numeric,numeric,numeric,numeric,text,text);
alter table archive.scenarios drop column distribution_url;
create function public.save_scenario_info(s bigint,name_in text,system_in text,players_in int,intro_in text,
  art_in int,tags_in text[],image_in text default null,pl_min_in int default null,one_modes_in text[] default '{}',
  voice_min_in numeric default null,voice_max_in numeric default null,text_min_in numeric default null,
  text_max_in numeric default null,writer_in text default null,translation_in text default null,catchphrase_in text default null,links_in jsonb default '[]')
returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare saved bigint; begin
  perform require_admin();
  if length(image_in)>699052 then raise exception '대표 이미지가 너무 큽니다.'; end if;
  if s is null then
    insert into scenarios(title,system_name,players,intro,art,pl_min,one_modes,voice_min,voice_max,text_min,text_max,writer,translation,catchphrase,links,ho_scope)
    values(name_in,system_in,players_in,intro_in,art_in,pl_min_in,one_modes_in,voice_min_in,voice_max_in,text_min_in,text_max_in,
      nullif(trim(writer_in),''),nullif(trim(translation_in),''),nullif(trim(catchphrase_in),''),links_in,case when '은닉 HO'=any(tags_in) then 'has_private' else 'unknown' end)
    returning id into saved;
  else
    update scenarios set title=name_in,system_name=system_in,players=players_in,intro=intro_in,art=art_in,pl_min=pl_min_in,
      one_modes=one_modes_in,voice_min=voice_min_in,voice_max=voice_max_in,text_min=text_min_in,text_max=text_max_in,
      writer=nullif(trim(writer_in),''),translation=nullif(trim(translation_in),''),catchphrase=nullif(trim(catchphrase_in),''),links=links_in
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
revoke all on function public.save_scenario_info(bigint,text,text,int,text,int,text[],text,int,text[],numeric,numeric,numeric,numeric,text,text,text,jsonb) from public,anon;
grant execute on function public.save_scenario_info(bigint,text,text,int,text,int,text[],text,int,text[],numeric,numeric,numeric,numeric,text,text,text,jsonb) to authenticated;
create or replace view archive.cards as
select s.id,s.title,s.system_name,s.players,s.text_min,s.voice_min,s.voice_max,s.writer,s.translation,s.catchphrase,s.links,s.intro,s.art,s.created_at,
 array(select t.label from archive.classifications c join archive.scenario_tags t on t.id=c.tid
       where c.sid=s.id order by t.label) tags,
 (select count(*) from archive.reviews r where r.sid=s.id) review_count,
 (select round(avg(r.overall),1) from archive.reviews r where r.sid=s.id) rating,
 cover.revision as cover_revision,coalesce(s.pl_min,s.players) pl_min,s.one_modes,s.text_max,s.ho_scope
from archive.scenarios s left join archive.scenario_covers cover on cover.sid=s.id;
commit;
