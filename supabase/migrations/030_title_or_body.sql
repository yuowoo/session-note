begin;
-- A review needs a title or a body, not both. Either one may be empty.
alter table archive.reviews drop constraint reviews_title_check, drop constraint reviews_body_check,
  add constraint reviews_title_length check (length(trim(title)) <= 100),
  add constraint reviews_body_length check (length(trim(body)) <= 5000),
  add constraint reviews_title_or_body check (length(trim(title)) > 0 or length(trim(body)) > 0);

-- Admin edits follow the same rule.
create or replace function archive.change_review(r bigint,decision text,expected jsonb,changes jsonb default null)
returns void language plpgsql security definer set search_path=archive,pg_temp as $$
declare data jsonb; section jsonb; clean_title text; clean_body text;
begin
 perform require_admin();
 perform 1 from reviews where id=r for update;
 data:=reported_review_data(r);
 if data is null then raise exception '삭제된 리뷰입니다.'; end if;
 if data is distinct from expected then raise exception '내용이나 신고가 변경되었습니다. 새로 불러와 확인해 주세요.'; end if;
 if decision='delete' then
   delete from reviews where id=r;
 elsif decision='edit' then
   clean_title:=trim(changes->>'title'); clean_body:=trim(changes->>'body');
   clean_title:=coalesce(clean_title,''); clean_body:=coalesce(clean_body,'');
   if length(clean_title)>100 or length(clean_body)>5000 or (clean_title='' and clean_body='')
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
commit;
