begin;
create table archive.scenario_covers (
  sid bigint primary key references archive.scenarios(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  image bytea not null check (
    octet_length(image) between 20 and 524288
    and substring(image from 1 for 4) = decode('52494646','hex')
    and substring(image from 9 for 4) = decode('57454250','hex')
  )
);
alter table archive.scenario_covers enable row level security;
revoke all on archive.scenario_covers from public, anon, authenticated;

-- Keep the catalog small. Only the image revision travels with a scenario.
create or replace view archive.cards as
select s.*,
  array(select t.label from archive.classifications c join archive.scenario_tags t on t.id=c.tid where c.sid=s.id order by t.label) tags,
  (select count(*) from archive.reviews r where r.sid=s.id) review_count,
  (select round(avg(v.score),1) from archive.scores v join archive.reviews r on r.id=v.rid where r.sid=s.id) rating,
  cover.revision as cover_revision
from archive.scenarios s left join archive.scenario_covers cover on cover.sid=s.id;

create function public.scenario_cover(s bigint, revision_in uuid) returns text
language sql stable security definer set search_path=archive,pg_temp as $$
  select replace(encode(image,'base64'),chr(10),'') from scenario_covers
  where sid=s and revision=revision_in
$$;
revoke all on function public.scenario_cover(bigint,uuid) from public;
grant execute on function public.scenario_cover(bigint,uuid) to anon,authenticated;

create function public.save_scenario_cover(s bigint,name_in text,system_in text,genre_in text,
  players_in int,hours_in numeric,intro_in text,art_in int,tags_in text[],image_in text)
returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare saved bigint;
begin
  perform require_admin();
  if length(image_in)>699052 then raise exception '대표 이미지가 너무 큽니다.'; end if;
  saved := public.save_scenario(s,name_in,system_in,genre_in,players_in,hours_in,intro_in,art_in,tags_in);
  -- NULL retains the current image. An empty string restores the preset.
  if image_in='' then
    delete from scenario_covers where sid=saved;
  elsif image_in is not null then
    insert into scenario_covers(sid,image) values(saved,decode(image_in,'base64'))
    on conflict(sid) do update set image=excluded.image,revision=excluded.revision;
  end if;
  return saved;
end $$;
revoke all on function public.save_scenario_cover(bigint,text,text,text,int,numeric,text,int,text[],text) from public,anon;
grant execute on function public.save_scenario_cover(bigint,text,text,text,int,numeric,text,int,text[],text) to authenticated;
commit;
