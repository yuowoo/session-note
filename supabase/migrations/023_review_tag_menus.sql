begin;

-- Existing kind values are stable menu keys, including for historical reviews.
create table archive.tag_menus (
  name text primary key check (name = trim(name) and length(name) between 1 and 40)
);
alter table archive.tag_menus enable row level security;
revoke all on archive.tag_menus from public, anon, authenticated;
insert into archive.tag_menus values ('긍정'), ('부정'), ('중립');
alter table archive.keywords
  drop constraint keywords_kind_check,
  add foreign key (kind) references archive.tag_menus(name);

create function public.shared_tag_editor() returns jsonb
language plpgsql stable security definer set search_path=archive,pg_temp as $$
begin
  perform require_admin();
  return jsonb_build_object(
    'menus',(select jsonb_agg(name order by name) from tag_menus),
    'tags',(select coalesce(jsonb_agg(to_jsonb(t) order by label,id),'[]') from (
      select k.id,k.label,k.icon,k.kind,(select count(*) from selections s where s.kid=k.id) uses
      from keywords k where k.owner is null and k.approved and not k.retired
    ) t));
end $$;

create function public.save_shared_tag(k bigint,label_in text,icon_in text,menu text,create_menu boolean)
returns bigint language plpgsql security definer set search_path=archive,pg_temp as $$
declare result bigint;
begin
  perform require_admin();
  menu := trim(menu);
  if create_menu then
    if menu in ('좋았던 점','아쉬운 점','그 밖에','내 키워드') then
      raise exception '이미 사용 중인 메뉴 이름입니다.';
    end if;
    insert into tag_menus(name) values(menu);
  end if;
  result := public.save_tag(true,k,label_in,icon_in);
  update keywords set kind=menu where id=result;
  return result;
end $$;

-- The existing delete_tag RPC retains its old retirement semantics for older
-- clients and personal tags. Only the explicit admin confirmation removes links.
create function public.remove_shared_tag(k bigint,expected_uses bigint) returns void
language plpgsql security definer set search_path=archive,pg_temp as $$
declare removed bigint;
begin
  perform require_admin();
  perform 1 from keywords where id=k and owner is null and approved and not retired for update;
  if not found then raise exception '삭제할 수 없는 기본 태그입니다.'; end if;
  delete from selections where kid=k;
  get diagnostics removed = row_count;
  if removed is distinct from expected_uses then
    raise exception '사용 중인 리뷰 수가 바뀌었습니다. 다시 확인해 주세요.';
  end if;
  delete from keywords where id=k;
end $$;
revoke all on function public.shared_tag_editor(), public.save_shared_tag(bigint,text,text,text,boolean),
  public.remove_shared_tag(bigint,bigint) from public,anon,authenticated;
grant execute on function public.shared_tag_editor(), public.save_shared_tag(bigint,text,text,text,boolean),
  public.remove_shared_tag(bigint,bigint) to authenticated;
commit;
