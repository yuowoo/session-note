begin;
-- When a like was given, so My Page can list the latest likes first.
alter table archive.scenario_likes add column created_at timestamptz not null default clock_timestamp();

create function public.my_liked_scenarios() returns jsonb
language sql stable security definer set search_path=archive_visible,archive,pg_temp as $$
  select coalesce(jsonb_agg(l.sid order by l.created_at desc, l.sid desc), '[]')
  from archive.scenario_likes l join archive_visible.scenarios sc on sc.id=l.sid
  where l.owner=archive.member_id()
$$;
revoke all on function public.my_liked_scenarios() from public,anon,authenticated;
grant execute on function public.my_liked_scenarios() to authenticated;
commit;
