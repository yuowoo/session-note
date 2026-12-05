begin;
set local search_path = archive, public;

alter table reviews drop constraint reviews_sid_fkey,
  add constraint reviews_sid_fkey foreign key (sid) references scenarios on delete restrict;
alter table admissions drop constraint admissions_sid_fkey,
  add constraint admissions_sid_fkey foreign key (sid) references scenarios on delete restrict;

create function public.delete_scenario(s bigint) returns void
language plpgsql security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  perform 1 from scenarios where id=s for update;
  if not found then raise exception '시나리오를 찾을 수 없습니다.'; end if;
  if exists(select from reviews where sid=s) or exists(select from admissions where sid=s) then
    raise exception '리뷰 또는 완주자 방 참여 기록이 있는 시나리오는 삭제할 수 없습니다.';
  end if;
  delete from scenarios where id=s;
end $$;

alter table keywords add column owner uuid references profiles(id) on delete cascade,
  add column icon text not null default '🏷️' check(length(trim(icon)) between 1 and 12),
  add column retired boolean not null default false;
drop index keywords_normalized;
create unique index keywords_default_name on keywords(lower(regexp_replace(label,'[[:space:]]','','g')))
  where owner is null and not retired;
create unique index keywords_personal_name on keywords(owner,lower(regexp_replace(label,'[[:space:]]','','g')))
  where owner is not null and not retired;

-- Application roles access private tables only through RPC.
create function archive.is_admin() returns boolean language sql stable security definer
set search_path=archive,pg_temp as $$
  select member_login() and exists(select from profiles where id=auth.uid() and admin)
$$;
create policy manage_defaults on keywords for all to authenticated
  using(owner is null and archive.is_admin())
  with check(owner is null and archive.is_admin());
create policy manage_personal on keywords for all to authenticated
  using(owner=auth.uid() and archive.member_login())
  with check(owner=auth.uid() and archive.member_login() and approved);
create policy admin_scenarios on scenarios for all to authenticated
  using(archive.is_admin()) with check(archive.is_admin());

create function public.managed_tags(shared boolean) returns jsonb language plpgsql stable
security definer set search_path=archive,pg_temp as $$
declare actor uuid := member_id();
begin
  if shared then perform require_admin(); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'icon',icon) order by label,id),'[]')
    from keywords where approved and not retired and
    (case when shared then owner is null else owner=actor end));
end $$;

create function public.save_tag(shared boolean,k bigint,label_in text,icon_in text)
returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare actor uuid := member_id(); result bigint;
begin
  if shared then perform require_admin(); end if;
  if k is null then
    insert into keywords(label,icon,kind,approved,owner) values(trim(label_in),trim(icon_in),'중립',true,
      case when shared then null else actor end) returning id into result;
  else
    update keywords set label=trim(label_in),icon=trim(icon_in)
    where id=k and approved and not retired and (case when shared then owner is null else owner=actor end)
    returning id into result;
    if not found then raise exception '관리할 수 없는 태그입니다.'; end if;
  end if;
  return result;
end $$;

create function public.delete_tag(shared boolean,k bigint) returns void
language plpgsql security definer set search_path=archive,pg_temp as $$
declare actor uuid := member_id();
begin
  if shared then perform require_admin(); end if;
  update keywords set retired=true where id=k and approved and not retired
    and (case when shared then owner is null else owner=actor end);
  if not found then raise exception '관리할 수 없는 태그입니다.'; end if;
end $$;

create or replace function public.scenario_detail(s bigint) returns jsonb language sql stable
security definer set search_path=archive,pg_temp as $$
  select jsonb_build_object('card',to_jsonb(c),'criteria',(
    select coalesce(jsonb_agg(to_jsonb(x) order by position,id),'[]') from (
      select k.*,count(v.score) voters,round(avg(v.score),1) average from criteria k
      left join (select sc.* from scores sc join reviews r on r.id=sc.rid where r.sid=s) v on v.cid=k.id
      where active group by k.id
    ) x),'keywords',(
    select coalesce(jsonb_agg(to_jsonb(x) order by hits desc,id),'[]') from (
      select k.id,k.label,k.icon,k.kind,k.owner is not null as personal,
        not retired and (owner is null or (member_login() and owner=auth.uid())) is true as selectable,
        (select count(*) from selections t join reviews r on r.id=t.rid where t.kid=k.id and r.sid=s) hits
      from keywords k where approved
    ) x where selectable or hits>0))
  from cards c where id=s
$$;

update keywords k set icon=v.icon from (values
  ('스토리가 좋아요','📖'),
  ('자유도가 높아요','🧭'),
  ('NPC가 매력적이에요','🎭'),
  ('PC 간 균형이 좋아요','⚖️'),
  ('RP하기 좋아요','💬'),
  ('몰입감이 높아요','🌊'),
  ('연출이 인상적이에요','🎬'),
  ('스토리가 아쉬워요','📚'),
  ('자유도가 낮아요','🛤️'),
  ('PC 간 균형이 아쉬워요','⚖️'),
  ('진행이 어려워요','🧩'),
  ('준비 부담이 커요','📝'),
  ('선택지가 제한적이에요','🚧'),
  ('호불호가 갈려요','🔀'),
  ('플레이 시간이 길어요','⏳')) v(label,icon) where k.label=v.label;
create or replace function public.moderation() returns jsonb language plpgsql stable security definer set search_path=archive,pg_temp as $$begin perform require_admin();return jsonb_build_object('tags',(select coalesce(jsonb_agg(to_jsonb(k) order by id),'[]') from keywords k where owner is null and not retired),'reports',(select coalesce(jsonb_agg(to_jsonb(x) order by id desc),'[]') from(select id,rid,mid,reason,created_at from reports)x));end$$;
create or replace function public.resolve_keyword(k bigint,decision text,target bigint default null) returns void language plpgsql security definer set search_path=archive,pg_temp as $$begin perform require_admin();perform 1 from keywords where id=k and not approved for update;if not found then raise exception '대기 중인 제안이 없습니다.';end if;
if decision='approve' then update keywords set approved=true where id=k;elsif decision='reject' or (decision='merge' and exists(select 1 from keywords where id=target and approved and owner is null and not retired)) then delete from keywords where id=k;else raise exception '처리할 수 없습니다.';end if;end$$;
create or replace function public.write_review(s bigint,r bigint,nick text,side text,heading text,content text,hidden boolean,points jsonb,tags bigint[]) returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare result bigint; is_guest boolean:=not member_login(); old reviews; begin
perform consume('review',10);
if r is not null then select * into old from reviews where id=r and sid=s and owner=auth.uid() for update;if not found then raise exception '본인의 리뷰만 수정할 수 있습니다.';end if;end if;
if is_guest or old.guest then perform use_guest();else perform member_id();end if;
-- Serialize tag edits and selection checks. A retired tag can be kept only on its original review.
perform 1 from keywords where id=any(tags) order by id for share;
if exists(select 1 from jsonb_object_keys(points) c where not exists(select 1 from criteria where id=c::bigint and active)) or exists(select 1 from unnest(tags)t where not exists(select 1 from keywords where id=t and approved
  and (owner is null or (not is_guest and owner=auth.uid()))
  and (not retired or exists(select from selections prev where prev.rid=r and prev.kid=t)))) then raise exception '유효하지 않은 평가 항목입니다.';end if;
if r is null then insert into reviews(sid,owner,guest,nickname,role,title,body,spoiler) values(s,auth.uid(),is_guest,trim(nick),side,trim(heading),trim(content),hidden) returning id into result;
else result:=r;update reviews set nickname=trim(nick),role=side,title=trim(heading),body=trim(content),spoiler=hidden where id=r;
delete from scores where rid=r and cid in(select id from criteria where active);delete from selections where rid=r;end if;
insert into scores select result,key::bigint,value::numeric from jsonb_each_text(points);
insert into selections select distinct result,t from unnest(tags)t;return result;end$$;
revoke all on function public.delete_scenario(bigint) from public,anon,authenticated;
grant execute on function public.delete_scenario(bigint) to authenticated;
revoke all on function public.managed_tags(boolean) from public,anon,authenticated;
grant execute on function public.managed_tags(boolean) to authenticated;
revoke all on function public.save_tag(boolean,bigint,text,text) from public,anon,authenticated;
grant execute on function public.save_tag(boolean,bigint,text,text) to authenticated;
revoke all on function public.delete_tag(boolean,bigint) from public,anon,authenticated;
grant execute on function public.delete_tag(boolean,bigint) to authenticated;
commit;
