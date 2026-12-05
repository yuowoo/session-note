begin;
-- The notification only invalidates a room. Message text is fetched through room_read.
create function archive.notify_room() returns trigger language plpgsql security definer set search_path=archive,pg_temp as $$
declare room_id bigint;begin room_id:=coalesce(new.sid,old.sid);
perform realtime.send('{}'::jsonb,'changed','afterroll-room-'||room_id,true);
return null;end$$;
create trigger notify_room after insert or delete on archive.messages for each row execute function archive.notify_room();
create function public.can_receive_room(topic_in text) returns boolean language sql stable security definer set search_path=archive,pg_temp as $$
select password_login() and exists(select 1 from admissions where owner=auth.uid() and topic_in='afterroll-room-'||sid)$$;
revoke all on function public.can_receive_room(text) from public,anon;
grant execute on function public.can_receive_room(text) to authenticated;
create policy afterroll_receive on realtime.messages for select to authenticated using(extension='broadcast' and public.can_receive_room(realtime.topic()));
commit;
