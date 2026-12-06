begin;
-- Members always review under their profile nickname; the nickname argument is kept for the signature
-- and is used only by the guest path (guest_save_review), which does not call this function.
create or replace function public.write_review(s bigint, r bigint, nick text, side text, heading text, content text,
  hidden boolean, points jsonb, tags bigint[]) returns bigint
language plpgsql security definer set search_path = archive_visible, archive, pg_temp as $$
declare own_nick text;
begin
  perform consume('review', 10);
  perform member_id();
  select nickname into own_nick from profiles where id = auth.uid();
  if own_nick is null then raise exception '프로필 닉네임을 먼저 정해 주세요.'; end if;
  if r is not null then
    perform 1 from reviews where id = r and sid = s and owner = auth.uid() and not guest for update;
    if not found then raise exception '본인의 리뷰만 수정할 수 있습니다.'; end if;
  end if;
  return archive.save_review_core(auth.uid(), null, s, r, own_nick, side, heading, content, hidden, points, tags);
end $$;
commit;
