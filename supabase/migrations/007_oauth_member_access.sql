begin;
create function archive.member_login() returns boolean language sql stable set search_path=pg_catalog as $$
 select exists(select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) as a
 where a->>'method' in ('password','oauth'))
$$;
do $migration$
declare target regprocedure; definition text;
begin
 foreach target in array array[
 'archive.member_id()'::regprocedure,'public.me()'::regprocedure,'public.profile_save(text)'::regprocedure,
 'public.write_review(bigint,bigint,text,text,text,text,boolean,jsonb,bigint[])'::regprocedure,
 'public.remove_review(bigint)'::regprocedure,'public.can_receive_room(text)'::regprocedure]
 loop
 definition := pg_get_functiondef(target);
 execute replace(replace(definition,'password_login()', 'member_login()'),'비밀번호 로그인이 필요합니다.','회원 로그인이 필요합니다.');
 end loop;
end $migration$;
commit;
