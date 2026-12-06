begin;

create table archive.scenario_likes (
  sid bigint not null references archive.scenarios(id) on delete cascade,
  owner uuid not null references archive.profiles(id) on delete cascade,
  primary key (sid, owner)
);
alter table archive.scenario_likes enable row level security;
revoke all on archive.scenario_likes from public, anon, authenticated;
create policy own_scenario_like on archive.scenario_likes for all to authenticated
  using (owner = auth.uid() and archive.member_login())
  with check (owner = auth.uid() and archive.member_login());

create or replace function public.catalog() returns jsonb
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
    'rating_count', (select count(r.overall) from archive_visible.reviews r where r.sid=c.id),
    'scenario_likes', (select count(*) from archive.scenario_likes l where l.sid=c.id)
  ) order by c.id), '[]') from archive_visible.cards c
$$;

create function public.scenario_like_state(s bigint) returns jsonb
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select jsonb_build_object('count', count(l.owner), 'liked',
    archive.member_login() and coalesce(bool_or(l.owner=auth.uid()), false))
  from archive_visible.scenarios sc left join archive.scenario_likes l on l.sid=sc.id
  where sc.id=s group by sc.id
$$;

create function public.set_scenario_like(s bigint, wanted boolean) returns jsonb
language plpgsql security definer set search_path=archive_visible,archive,pg_temp as $$
declare actor uuid := archive.member_id();
begin
  perform 1 from archive_visible.scenarios where id=s for update;
  if not found or wanted is null then raise exception '요청을 확인해 주세요.'; end if;
  if wanted then
    insert into archive.scenario_likes values(s,actor) on conflict do nothing;
  else
    delete from archive.scenario_likes where sid=s and owner=actor;
  end if;
  return public.scenario_like_state(s);
end $$;
revoke all on function public.scenario_like_state(bigint), public.set_scenario_like(bigint,boolean) from public,anon,authenticated;
grant execute on function public.scenario_like_state(bigint) to anon,authenticated;
grant execute on function public.set_scenario_like(bigint,boolean) to authenticated;
commit;
