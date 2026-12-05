begin;
alter table archive.reports add column handled_at timestamptz;
alter table archive.reviews add column moderated_at timestamptz, add column moderated_by uuid;

create function archive.reported_review_data(r bigint) returns jsonb language sql stable
set search_path=archive,pg_temp as $$
 select jsonb_build_object('nickname',v.nickname,'title',v.title,'body',v.body,'spoiler',v.spoiler,
   'sections',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'body',s.body) order by position)
     from review_sections s where s.rid=r),'[]'),
   'comments',(select count(*) from review_comments where rid=r),'likes',(select count(*) from review_likes where rid=r),
   'reports',(select jsonb_agg(id order by id) from reports where rid=r and handled_at is null))
 from reviews v where v.id=r
$$;
create function public.reported_review(r bigint) returns jsonb language plpgsql stable security definer
set search_path=archive,pg_temp as $$
declare data jsonb;
begin
 perform require_admin();
 data:=reported_review_data(r);
 if data->>'reports' is null then raise exception '대기 중인 리뷰 신고가 없습니다.'; end if;
 return data;
end $$;

create function public.handle_review_report(r bigint,decision text,expected jsonb,changes jsonb default null)
returns void language plpgsql security definer set search_path=archive,pg_temp as $$
declare data jsonb; section jsonb; clean_title text; clean_body text;
begin
 perform require_admin();
 perform 1 from reviews where id=r for update;
 data:=reported_review_data(r);
 if data->>'reports' is null then raise exception '이미 처리되었거나 삭제된 리뷰입니다.'; end if;
 if data is distinct from expected then raise exception '내용이나 신고가 변경되었습니다. 새로 불러와 확인해 주세요.'; end if;
 if decision='delete' then
   delete from reviews where id=r;
 elsif decision='edit' then
   clean_title:=trim(changes->>'title'); clean_body:=trim(changes->>'body');
   if clean_title is null or length(clean_title) not between 1 and 100 or clean_body is null or length(clean_body) not between 1 and 5000
     or jsonb_typeof(changes->'sections') is distinct from 'array' then raise exception '제목과 본문을 확인해 주세요.'; end if;
   if (select array_agg(elem->>'id' order by ord) from jsonb_array_elements(changes->'sections') with ordinality as t(elem,ord))
      is distinct from (select array_agg(elem->>'id' order by ord) from jsonb_array_elements(data->'sections') with ordinality as t(elem,ord))
     then raise exception '스포일러 항목을 다시 확인해 주세요.'; end if;
   for section in select value from jsonb_array_elements(changes->'sections') loop
     update review_sections set title=nullif(trim(section->>'title'),''),body=trim(section->>'body')
       where rid=r and id=(section->>'id')::bigint;
   end loop;
   update reviews set title=clean_title,body=clean_body,moderated_at=now(),moderated_by=member_id() where id=r;
   update reports set handled_at=now() where rid=r and handled_at is null;
 else raise exception '지원하지 않는 처리입니다.';
 end if;
end $$;

create or replace function public.review_feed(s bigint,mine boolean default false) returns jsonb
language sql stable security definer set search_path=archive,pg_temp as $$
 select coalesce(jsonb_agg(item || review_activity(v.id) || jsonb_build_object('admin_edited',v.moderated_at is not null) order by position),'[]')
 from jsonb_array_elements(public.review_list(s,mine)) with ordinality as items(item,position)
 join reviews v on v.id=(item->>'id')::bigint
$$;
revoke all on function archive.reported_review_data(bigint),public.reported_review(bigint),public.handle_review_report(bigint,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.reported_review(bigint),public.handle_review_report(bigint,text,jsonb,jsonb) to authenticated;
create or replace function public.moderation() returns jsonb language plpgsql stable security definer set search_path=archive,pg_temp as $$begin perform require_admin();return jsonb_build_object('tags',(select coalesce(jsonb_agg(to_jsonb(k) order by id),'[]') from keywords k where owner is null and not retired),'reports',(select coalesce(jsonb_agg(to_jsonb(x) order by id desc),'[]') from(select id,rid,mid,reason,created_at from reports where handled_at is null)x));end$$;
commit;
