begin;
create function archive.check_review_report_author() returns trigger
language plpgsql set search_path=archive,pg_temp as $$
begin
  if exists (select from reviews where id=new.rid and owner=new.reporter) then
    raise exception '본인이 작성한 리뷰는 신고할 수 없습니다.';
  end if;
  return new;
end $$;
revoke all on function archive.check_review_report_author() from public, anon, authenticated;
create trigger check_review_report_author before insert on archive.reports
for each row when (new.rid is not null) execute function archive.check_review_report_author();
commit;
