import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { reviewArgs } from "../src/lib/model.ts";
import { reviewDoc, splitReview } from "../src/lib/editor-markdown.ts";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
const db = new PGlite({ extensions: { pgcrypto } });
const alice = "00000000-0000-4000-8000-000000000001",
  bob = "00000000-0000-4000-8000-000000000002",
  carol = "00000000-0000-4000-8000-000000000003";
let rid, mid;
async function exec(sql, params = []) {
  return (await db.query(sql, params)).rows;
}
async function value(sql, params = []) {
  return Object.values((await exec(sql, params))[0])[0];
}
async function login(
  id,
  method = "password",
  sid = crypto.randomUUID(),
  age = 0,
) {
  await db.exec("reset role");
  await value("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({
      sub: id,
      session_id: sid,
      amr: [{ method, timestamp: Math.floor(Date.now() / 1000) - age }],
    }),
  ]);
  await db.exec("set role authenticated");
}
async function write(r = null, points = { 5: 4, 7: 5 }, tags = [1, 2]) {
  return value(
    "select public.write_review(1,$1,'물결','PL','비밀 제목','비밀 본문',true,$2,$3)",
    [r, JSON.stringify({overall:r == null ? 4.5 : 2.5, ...points}), tags],
  );
}
before(async () => {
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade,created_at timestamptz default clock_timestamp(),not_after timestamptz);create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;grant usage on schema auth to anon,authenticated;
 create schema realtime;create table realtime.messages(extension text);alter table realtime.messages enable row level security;create function realtime.topic() returns text language sql as $$select current_setting('realtime.topic',true)$$;create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$select null::void$$;
 create schema extensions;create extension pgcrypto schema extensions;`);
  for (const file of (await readdir("supabase/migrations")).sort())
    await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
  await exec("insert into auth.users values($1),($2),($3)", [alice, bob, carol]);
});
// A failed statement aborts the surrounding transaction, so expected failures run inside a savepoint.
async function fails(sql, params, pattern) {
  await db.exec("savepoint expected_failure");
  await assert.rejects(value(sql, params), pattern);
  await db.exec("rollback to savepoint expected_failure");
}
async function anon(ip = "198.51.100.1") {
  await db.exec("reset role");
  await value("select set_config('request.jwt.claims','',false)");
  await value("select set_config('request.headers',$1,false)", [JSON.stringify({ "x-forwarded-for": ip })]);
  await db.exec("set role anon");
}
function guestSave(r, pw, { nick = "바람", sid = 1, body = "비회원 후기", hidden = false } = {}) {
  return value(
    "select public.guest_save_review($1,$2,$3,$4,'PL','비회원 제목',$5,$6,$7,$8,null,$9,$10)",
    [sid, r, nick, pw, body, hidden, JSON.stringify({ overall: 4 }), [1], [], []],
  );
}
async function clearGuests() {
  await db.exec("reset role");
  await exec("delete from archive.reviews where guest");
  await exec("delete from archive.guest_throttle");
}
after(() => db.close());
test("리뷰 없는 시나리오의 회원별 좋아요, 중복 요청 및 권한", async () => {
  const state = () => value("select public.scenario_like_state(1)");
  const like = wanted => value("select public.set_scenario_like(1,$1)", [wanted]);
  await db.exec("begin");
  try {
    await anon();
    assert.deepEqual(await state(), {count: 0, liked: false});
    await assert.rejects(like(true), /permission denied/);
  } finally {
    await db.exec("rollback");
  }
  await db.exec("begin");
  try {
    for (const id of [alice, bob]) {
      await login(id);
      await value("select public.profile_save('탐사자')");
    }
    await login(alice);
    assert.deepEqual(await like(true), {count: 1, liked: true});
    assert.deepEqual(await like(true), await state());
    await login(bob);
    assert.deepEqual(await like(false), {count: 1, liked: false});
    assert.deepEqual(await like(true), {count: 2, liked: true});
    await login(alice);
    assert.deepEqual(await state(), {count: 2, liked: true});
    assert.deepEqual(await like(false), {count: 1, liked: false});
    await anon();
    const card = (await value("select public.catalog()")).find(c => c.id === 1);
    assert.deepEqual([card.scenario_likes, card.review_count, card.rating_count, card.rating], [1, 0, 0, null]);
    assert.deepEqual(await state(), {count: 1, liked: false});
    await fails("select public.my_liked_scenarios()", [], /permission denied/);
    await login(bob);
    assert.deepEqual(await value("select public.my_liked_scenarios()"), [1]);
    await login(alice);
    assert.deepEqual(await value("select public.my_liked_scenarios()"), []);
    await login(bob,"otp");
    await fails("select public.my_liked_scenarios()", [], /회원/);
    await assert.rejects(like(false), /회원/);
  } finally {
    await db.exec("rollback");
  }
});

test("카드 평점은 공개 리뷰의 전체 만족도가 있는 인원만 집계한다", async () => {
  await db.exec("begin");
  try {
    await exec(`insert into archive.reviews(sid,owner,guest,nickname,role,title,body,spoiler,overall,admin_hidden)
      values (1,$1,false,'가을','PL','제목','본문',false,4.5,false),
             (1,$1,false,'가을','PL','제목','본문',false,null,false),
             (1,$1,false,'가을','PL','제목','본문',false,1,true)`, [alice]);
    const cards = await value("select public.catalog()");
    const rated = cards.find(c => c.id === 1), empty = cards.find(c => c.id === 2);
    assert.deepEqual([rated.review_count, rated.rating_count, rated.rating], [2, 1, 4.5]);
    assert.deepEqual([empty.rating_count, empty.rating], [0, null]);
  } finally {
    await db.exec("rollback");
  }
});

test("공개 카탈로그, 원본 테이블 및 쓰기 RPC 권한", async () => {
  await db.exec("set role anon");
  assert.equal((await value("select public.catalog()")).length, 6);
  await assert.rejects(
    exec("select * from archive.reviews"),
    /permission denied/,
  );
  await assert.rejects(write(), /permission denied/);
  await assert.rejects(exec("select public.room_read(1)"), /permission denied/);
});
test("회원 리뷰와 선택 평가, 스포일러 제목·본문 분리", async () => {
  await login(alice);
  await exec("select public.profile_save('탐사자')");
  rid = await write();
  const [entry] = await value("select public.review_list(1)");
  assert.equal(entry.title, null);
  assert.equal(entry.body, null);
  assert.equal(entry.owned, true);
  assert.equal(
    (await value("select public.open_review($1)", [rid])).title,
    "비밀 제목",
  );
  const d = await value("select public.scenario_detail(1)");
  assert.equal(d.card.rating, 4.5);
  assert.equal(d.criteria[1].voters, 0);
  assert.equal(d.criteria[1].average, null);
  assert.equal(d.keywords[0].hits, 1);
});
test("타인 수정·삭제 차단 및 미동의 방 차단", async () => {
  await login(bob);
  await exec("select public.profile_save('다른 탐사자')");
  await assert.rejects(write(rid));
  await assert.rejects(exec("select public.remove_review($1)", [rid]));
  assert.equal(await value("select public.room_read(1)"), null);
  await assert.rejects(exec("select public.room_post(1,'내용')"));
});
test("수정 집계 갱신 및 잘못된 점수의 전체 롤백", async () => {
  await login(alice);
  await write(rid, { 6: 0.5, 7: 4.5 }, [4]);
  await assert.rejects(write(rid, { 6: 3.25 }));
  await assert.rejects(write(rid, { 6: -0.5 }));
  await assert.rejects(write(rid, { 5: 6 }, [1]));
  let d = await value("select public.scenario_detail(1)");
  assert.equal(d.card.rating, 2.5);
  assert.equal(d.criteria[0].voters, 0);
  assert.equal(d.keywords[0].id, 4);
  assert.equal(d.keywords.find((t) => t.id === 1).hits, 0);
});
test("시나리오별 완주 동의, 회원만 읽기, 작성자 삭제, 회원 신고", async () => {
  await login(alice);
  await assert.rejects(exec("select public.room_join(1,false)"));
  await exec("select public.room_join(1,true)");
  await exec("select public.room_post(1,'완주자 메시지')");
  mid = (await value("select public.room_read(1)"))[0].id;
  assert.equal(await value("select public.room_read(2)"), null);
  assert.equal(
    await value("select public.can_receive_room('afterroll-room-1')"),
    true,
  );
  await login(bob);
  assert.equal(
    await value("select public.can_receive_room('afterroll-room-1')"),
    false,
  );
  await assert.rejects(exec("select public.room_delete($1)", [mid]));
  await assert.rejects(
    exec("select public.report_item(null,$1,'사유')", [mid]),
  );
  await exec("select public.room_join(1,true)");
  await exec("select public.report_item(null,$1,'사유')", [mid]);
  await assert.rejects(
    exec("select public.report_item(null,$1,'사유')", [mid]),
  );
  await login(alice, "otp");
  await assert.rejects(exec("select public.room_read(1)"));
  assert.equal(
    await value("select public.can_receive_room('afterroll-room-1')"),
    false,
  );
  await login(alice);
  await exec("select public.room_delete($1)", [mid]);
  assert.deepEqual(await value("select public.room_read(1)"), []);
});
test("회원 리뷰는 보낸 닉네임과 상관없이 프로필 닉네임으로 저장", async () => {
  await db.exec("reset role; begin");
  try {
    const user = crypto.randomUUID();
    await exec("insert into auth.users values($1)", [user]);
    await login(user);
    await value("select public.profile_save('고정 닉네임')");
    const r = await value("select public.save_titled_review(1,null,'다른 이름','PL','고정 확인','본문',false,'{\"overall\":4}','{1}',null,'{}','{}')");
    await value("select public.save_titled_review(1,$1,'또 다른 이름','PL','고정 확인','수정 본문',false,'{\"overall\":4}','{1}',null,'{}','{}')", [r]);
    const row = (await value("select public.review_feed(1,false)")).find(x => x.id === r);
    assert.equal(row.nickname, "고정 닉네임");
  } finally { await db.exec("rollback"); }
});
test("리뷰는 제목이나 본문 중 하나만 있어도 저장되고 둘 다 비면 거부", async () => {
  await db.exec("reset role; begin");
  try {
    const user = crypto.randomUUID();
    await exec("insert into auth.users values($1)", [user]);
    await login(user);
    await value("select public.profile_save('한쪽만')");
    const titleOnly = await value("select public.save_titled_review(1,null,'','PL','제목만','',false,'{\"overall\":4}','{}',null,'{}','{}')");
    const bodyOnly = await value("select public.save_titled_review(1,null,'','PL','','본문만',false,'{\"overall\":4}','{}',null,'{}','{}')");
    const feed = await value("select public.review_feed(1,false)");
    assert.equal(feed.find(x => x.id === titleOnly).body, "");
    assert.equal(feed.find(x => x.id === bodyOnly).title, "");
    await fails("select public.save_titled_review(1,null,'','PL','  ','  ',false,'{\"overall\":4}','{}',null,'{}','{}')", [], /reviews_title_or_body|check/);
  } finally { await db.exec("rollback"); }
});
test("완주자 방 말머리: 기본 일반, 개변 공유·정보 저장, 잘못된 말머리 거부", async () => {
  await db.exec("reset role; begin");
  try {
    await login(alice);
    await exec("select public.room_join(1,true)");
    await exec("select public.room_post(1,'잡담')");
    await exec("select public.room_post(1,'2장을 짧게 줄였어요','tip')");
    await exec("select public.room_post(1,'배포 페이지 https://example.com','info')");
    await fails("select public.room_post(1,'잘못','notice')", [], /check/);
    const rows = await value("select public.room_read(1)");
    assert.deepEqual(rows.slice(0, 3).map(r => r.category), ["info", "tip", "general"]);
    await db.exec("reset role");
    const context = await value("select context from archive.admin_content where kind='message' and label like '2장%'");
    assert.match(context, /개변 공유$/);
  } finally { await db.exec("rollback"); }
});
test("마이페이지 내 활동: 내 댓글·답글과 커뮤니티 글만, 숨김 리뷰 아래 댓글 제외", async () => {
  await db.exec("reset role; begin");
  try {
    await login(alice);
    await exec("select public.room_join(1,true)");
    await exec("select public.room_post(1,'내 팁','tip')");
    const r = await value("select public.save_titled_review(1,null,'','PL','활동 확인','본문',false,'{\"overall\":4}','{}',null,'{}','{}')");
    await exec("select public.save_review_comment($1,null,null,'내 댓글')", [r]);
    const top = (await value("select public.review_thread($1)", [r])).find(c => c.body === "내 댓글").id;
    await exec("select public.save_review_comment($1,null,$2,'내 답글')", [r, top]);
    let mine = await value("select public.my_activity()");
    assert.deepEqual(mine.comments.slice(0, 2).map(c => [c.body, c.reply, c.review_title]), [["내 답글", true, "활동 확인"], ["내 댓글", false, "활동 확인"]]);
    assert.deepEqual([mine.posts[0].body, mine.posts[0].category, mine.posts[0].sid], ["내 팁", "tip", 1]);
    await login(bob);
    mine = await value("select public.my_activity()");
    assert.ok(!mine.comments.some(c => c.rid === r) && !mine.posts.some(p => p.body === "내 팁"));
    await db.exec("reset role");
    await exec("update archive.reviews set admin_hidden=true where id=$1", [r]);
    await login(alice);
    mine = await value("select public.my_activity()");
    assert.ok(!mine.comments.some(c => c.rid === r));
    await anon();
    await fails("select public.my_activity()", [], /permission denied/);
  } finally { await db.exec("rollback"); }
});
test("알림: 내 리뷰의 댓글, 내 댓글의 답글, 내 리뷰의 남의 댓글에 달린 답글", async () => {
  await db.exec("reset role; begin");
  try {
    const nick = { [alice]: "알림앨리스", [bob]: "알림밥", [carol]: "알림캐럴" };
    for (const id of [alice, bob, carol]) { await login(id); await exec("select public.profile_save($1)", [nick[id]]); }
    await login(alice);
    const r = await value("select public.save_titled_review(1,null,'','PL','알림 확인','본문',false,'{\"overall\":4}','{}',null,'{}','{}')");
    const own = await value("select public.save_review_comment($1,null,null,'내가 단 댓글')", [r]);
    await login(bob);
    const bc = await value("select public.save_review_comment($1,null,null,'좋은 리뷰네요')", [r]);
    await value("select public.save_review_comment($1,null,$2,'제 답글이에요')", [r, own]);
    await value("select public.save_review_comment($1,null,null,'범인은 집사',true)", [r]);
    await login(carol);
    await value("select public.save_review_comment($1,null,$2,'저도 동감')", [r, bc]);
    await login(alice);
    await value("select public.save_review_comment($1,null,$2,'고마워요')", [r, bc]);
    let list = await value("select public.my_notifications()");
    assert.deepEqual(list.map(n => [n.kind, n.actor, n.target, n.excerpt, n.unread]), [
      ["review_reply", nick[carol], nick[bob], "저도 동감", true],
      ["comment", nick[bob], null, null, true],
      ["reply", nick[bob], nick[alice], "제 답글이에요", true],
      ["comment", nick[bob], null, "좋은 리뷰네요", true],
    ]);
    assert.equal(list[0].review_title, "알림 확인");
    assert.equal(list[1].spoiler, true);
    assert.equal(await value("select public.notification_count()"), 4);
    await exec("select public.mark_notifications_seen()");
    assert.equal(await value("select public.notification_count()"), 0);
    assert.ok((await value("select public.my_notifications()")).every(n => !n.unread));
    await login(bob);
    list = await value("select public.my_notifications()");
    assert.deepEqual(list.map(n => [n.kind, n.actor]), [["reply", nick[alice]], ["reply", nick[carol]]]);
    await db.exec("reset role");
    await exec("update archive.review_comments set admin_hidden=true, body=null where body='저도 동감'");
    await login(bob);
    assert.deepEqual((await value("select public.my_notifications()")).map(n => n.actor), [nick[alice]]);
    await login(carol);
    assert.deepEqual(await value("select public.my_notifications()"), []);
    // A reply to a reply stays under the same top-level comment and names whom it answered.
    const reply = await value("select public.save_review_comment($1,null,$2,'답글의 답글')", [r, own]);
    await login(alice);
    const leaf = await value("select public.save_review_comment($1,null,$2,'다시 답글')", [r, reply]);
    const thread = await value("select public.review_thread($1)", [r]);
    const row = thread.find(x => x.id === leaf);
    assert.deepEqual([row.parent, row.reply_to, row.reply_to_nickname], [own, reply, nick[carol]]);
    await login(carol);
    assert.deepEqual((await value("select public.my_notifications()")).map(n => [n.kind, n.actor]), [["reply", nick[alice]]]);
    await anon();
    await fails("select public.my_notifications()", [], /permission denied/);
  } finally { await db.exec("rollback"); }
});
test("사이트 안내 글: 누구나 읽고 관리자만 수정·되돌리기", async () => {
  await db.exec("reset role; begin");
  try {
    await anon();
    const page = await value("select public.site_page('about')");
    assert.match(page.body, /비영리 팬 아카이브/);
    // The demo build shows the same text from src/lib/about-default.md.
    const plain = (text) => text.replace(/\r/g, "").trimEnd();
    assert.equal(plain(page.body), plain(await readFile("src/lib/about-default.md", "utf8")));
    assert.equal(page.can_undo, false);
    await fails("select public.admin_save_site_page('about','바꿈')", [], /permission denied/);
    await login(bob);
    await exec("select public.profile_save('안내밥')");
    await fails("select public.admin_save_site_page('about','바꿈')", [], /관리자/);
    await db.exec("reset role");
    await exec("update archive.profiles set admin=true where id=$1", [bob]);
    await login(bob);
    const saved = await value("select public.admin_save_site_page('about','## 새 안내')");
    assert.deepEqual([saved.body, saved.can_undo], ["## 새 안내", true]);
    await fails("select public.admin_save_site_page('about','   ')", [], /20000/);
    const undone = await value("select public.admin_undo_site_page('about')");
    assert.match(undone.body, /비영리 팬 아카이브/);
    await anon();
    assert.equal((await value("select public.site_page('about')")).can_undo, false);
  } finally { await db.exec("rollback"); }
});
test("제보: 비회원도 보내고 관리자만 보며, 닫으면 연락처 삭제, 회원은 답변 알림", async () => {
  await db.exec("reset role; begin");
  try {
    await anon("198.51.100.77");
    const guest = await value("select public.submit_inquiry('takedown',1,'제가 이 시나리오의 작가입니다. 내려 주세요.','writer@example.com')");
    await fails("select public.submit_inquiry('bug',null,'짧음')", [], /10~2000/);
    await fails("select public.submit_inquiry('spam',null,'충분히 긴 내용이에요')", [], /종류/);
    for (let i = 0; i < 4; i++) await exec("select public.submit_inquiry('other',null,'반복 제보 내용입니다')");
    await fails("select public.submit_inquiry('other',null,'여섯 번째 제보입니다')", [], /너무 자주/);
    await fails("select public.admin_inquiries()", [], /permission denied/);
    await login(alice);
    await exec("select public.profile_save('제보앨리스')");
    const mine = await value("select public.submit_inquiry('bug',null,'댓글 버튼이 눌리지 않아요.')");
    await fails("select public.admin_inquiries()", [], /관리자/);
    await login(carol);
    await exec("select public.profile_save('제보관리자')");
    await db.exec("reset role");
    await exec("update archive.profiles set admin=true where id=$1", [carol]);
    await login(carol);
    let list = await value("select public.admin_inquiries()");
    const g = list.find(x => x.id === guest), m = list.find(x => x.id === mine);
    assert.deepEqual([g.kind, g.scenario !== null, g.contact, g.member], ["takedown", true, "writer@example.com", false]);
    assert.deepEqual([m.nickname, m.member, m.contact], ["제보앨리스", true, null]);
    assert.equal(await value("select public.admin_inquiry_count()"), 6);
    await exec("select public.admin_answer_inquiry($1,'고쳤어요. 알려 주셔서 고마워요.')", [mine]);
    await exec("select public.admin_close_inquiry($1,true)", [guest]);
    list = await value("select public.admin_inquiries()");
    assert.equal(list.find(x => x.id === guest).contact, null);
    assert.equal(list.at(-1).id, guest);
    assert.equal(await value("select public.admin_inquiry_count()"), 5);
    await login(alice);
    const notes = await value("select public.my_notifications()");
    assert.deepEqual([notes[0].kind, notes[0].excerpt, notes[0].detail], ["inquiry_answer", "고쳤어요. 알려 주셔서 고마워요.", "댓글 버튼이 눌리지 않아요."]);
    assert.equal(await value("select public.notification_count()"), 1);
    await login(carol);
    await exec("select public.admin_delete_inquiry($1)", [mine]);
    await login(alice);
    assert.equal(await value("select public.notification_count()"), 0);
  } finally { await db.exec("rollback"); }
});
test("스포일러 댓글: 작성자·관리자만 본문을 받고 다른 사람은 열어야 보임", async () => {
  await db.exec("reset role; begin");
  try {
    await login(alice);
    const r = await value("select public.save_titled_review(1,null,'','PL','댓글 스포 확인','본문',false,'{\"overall\":4}','{}',null,'{}','{}')");
    const c = await value("select public.save_review_comment($1,null,null,'범인은 집사',true)", [r]);
    await value("select public.save_review_comment($1,null,$2,'일반 답글')", [r, c]);
    let mine = (await value("select public.review_thread($1)", [r])).find(x => x.id === c);
    assert.deepEqual([mine.body, mine.spoiler, mine.deleted], ["범인은 집사", true, false]);
    await login(bob);
    const thread = await value("select public.review_thread($1)", [r]);
    const other = thread.find(x => x.id === c);
    assert.deepEqual([other.body, other.spoiler, other.deleted, other.nickname !== null], [null, true, false, true]);
    assert.equal(thread.find(x => x.parent === c).body, "일반 답글");
    assert.equal(await value("select public.open_review_comment($1)", [c]), "범인은 집사");
    await login(alice);
    await value("select public.save_review_comment($1,$2,null,'범인은 집사',false)", [r, c]);
    await login(bob);
    assert.equal((await value("select public.review_thread($1)", [r])).find(x => x.id === c).body, "범인은 집사");
  } finally { await db.exec("rollback"); }
});
test("비회원 닉네임은 회원 닉네임과 공백·대소문자 무시로 겹칠 수 없음", async () => {
  await clearGuests();
  await login(carol);
  await exec("select public.profile_save('Moon Light')");
  await anon();
  await assert.rejects(guestSave(null, "abcd", { nick: "moonlight" }), /회원이 사용 중/);
  await assert.rejects(guestSave(null, "abcd", { nick: " MOON  light " }), /회원이 사용 중/);
  assert.ok(await guestSave(null, "abcd", { nick: "Moon Light 2" }));
  await clearGuests();
});
test("비회원 닉네임·비밀번호 리뷰: 작성·수정·삭제와 동일한 실패 응답", async () => {
  await clearGuests();
  await login(carol);
  const member = await write();
  await anon();
  await assert.rejects(guestSave(null, "abc"), /4자 이상/);
  await assert.rejects(guestSave(null, "가".repeat(25)), /72바이트/);
  const g = await guestSave(null, "가".repeat(24));
  const g2 = await guestSave(null, "abcd", { nick: "물안개" });
  const row = (await value("select public.review_feed(1)")).find((r) => r.id === g);
  assert.equal(row.guest, true);
  assert.equal(row.owned, false);
  assert.equal(row.nickname, "바람");
  // 글 없음, 비밀번호 틀림, 회원 글, 시나리오 불일치가 모두 같은 응답(false/null)
  for (const [sql, args] of [
    ["select public.guest_check_review($1,$2)", [g2, "wrong"]],
    ["select public.guest_check_review($1,$2)", [987654, "abcd"]],
    ["select public.guest_check_review($1,$2)", [member, "abcd"]],
    ["select public.guest_remove_review($1,$2)", [g2, "wrong"]],
    ["select public.guest_remove_review($1,$2)", [987654, "abcd"]],
    ["select public.guest_remove_review($1,$2)", [member, "abcd"]],
  ]) assert.equal(await value(sql, args), false);
  assert.equal(await guestSave(g2, "wrong", { nick: "물안개" }), null);
  assert.equal(await guestSave(987654, "abcd", { nick: "물안개" }), null);
  assert.equal(await guestSave(member, "abcd", { nick: "물안개" }), null);
  assert.equal(await guestSave(g2, "abcd", { nick: "물안개", sid: 2 }), null);
  assert.equal(await value("select public.guest_check_review($1,$2)", [g2, "abcd"]), true);
  assert.equal(await guestSave(g2, "abcd", { nick: "물안개", body: "고친 후기" }), g2);
  assert.equal((await value("select public.review_feed(1)")).find((r) => r.id === g2).body, "고친 후기");
  // 회원 경로로는 비회원 글을 고치거나 지울 수 없고, 회원이 아닌 Auth 세션은 회원 함수를 못 씀
  await login(carol);
  await assert.rejects(write(g2), /본인/);
  await assert.rejects(exec("select public.remove_review($1)", [g2]), /본인/);
  await login(bob, "otp");
  await assert.rejects(write(), /회원/);
  await anon();
  assert.equal(await value("select public.guest_remove_review($1,$2)", [g2, "abcd"]), true);
  assert.equal(await value("select public.guest_remove_review($1,$2)", [g2, "abcd"]), false);
  assert.equal(await value("select public.guest_remove_review($1,$2)", [g, "가".repeat(24)]), true);
  await login(carol);
  await exec("select public.remove_review($1)", [member]);
  await db.exec("reset role");
  assert.equal(await value("select to_regclass('archive.otp_uses')::text"), null);
  assert.equal(await value("select to_regprocedure('archive.use_guest()')::text"), null);
  await clearGuests();
});
test("비회원 요청 제한: 위조한 x-forwarded-for 무시, 전체 상한, 비밀번호 시도 제한", async () => {
  await clearGuests();
  // 첫 항목을 바꿔도 마지막 항목(프록시가 붙인 IP)이 같으면 같은 버킷
  for (let i = 0; i < 5; i++) {
    await anon(`10.0.0.${i}, 203.0.113.7`);
    await guestSave(null, "abcd", { nick: "구름" });
  }
  await anon("spoofed, 203.0.113.7");
  await assert.rejects(guestSave(null, "abcd", { nick: "구름" }), /요청이 많아요/);
  await anon("203.0.113.8");
  const g = await guestSave(null, "abcd", { nick: "구름" });
  // IP 원문은 저장하지 않음
  await db.exec("reset role");
  assert.equal(Number(await value("select count(*) from archive.guest_throttle where key like '%203.0.113%'")), 0);
  // IP가 계속 바뀌어도 전체 상한에서 막힘
  await exec("update archive.guest_throttle set n=60 where key='new:all:hour'");
  await anon("203.0.113.99");
  await assert.rejects(guestSave(null, "abcd", { nick: "구름" }), /요청이 많아요/);
  // 글별 비밀번호 시도 제한: 있는 글과 없는 글이 같은 횟수, 같은 오류
  for (const target of [g, 424242]) {
    for (let i = 0; i < 10; i++) {
      await anon(`198.18.${i}.1`);
      assert.equal(await value("select public.guest_check_review($1,'nope')", [target]), false);
    }
    await anon("198.18.200.1");
    await assert.rejects(value("select public.guest_check_review($1,'abcd')", [target]), /요청이 많아요/);
  }
  // IP별 시도 제한: 글을 바꿔 가며 시도해도 20회에서 막힘
  await anon("198.19.0.1");
  for (let i = 0; i < 20; i++)
    assert.equal(await value("select public.guest_check_review($1,'nope')", [500000 + i]), false);
  await assert.rejects(value("select public.guest_check_review(600000,'nope')"), /요청이 많아요/);
  await clearGuests();
});
test("guest_hash 비노출: 피드·댓글·원문·관리자 조회·뷰 직접 조회와 뷰 보안 설정", async () => {
  await clearGuests();
  await anon();
  const g = await guestSave(null, "abcd", { nick: "새벽" });
  await login(carol);
  await exec("select public.save_review_comment($1,null,null,'회원 댓글')", [g]);
  const leaks = (v) => {
    const text = JSON.stringify(v);
    return text.includes("guest_hash") || /\$2[aby]\$/.test(text);
  };
  for (const who of ["anon", "member"]) {
    if (who === "anon") await anon(); else await login(carol);
    const feed = await value("select public.review_feed(1)");
    assert.ok(feed.some((r) => r.id === g));
    assert.ok(!leaks(feed));
    assert.ok(!leaks(await value("select public.review_thread($1,false)", [g])));
    assert.ok(!leaks(await value("select public.open_review($1)", [g])));
    await assert.rejects(exec("select * from archive_visible.reviews"), /permission denied/);
    await assert.rejects(exec("select guest_hash from archive.reviews"), /permission denied/);
  }
  await db.exec("reset role");
  await exec("update archive.profiles set admin=true where id=$1", [carol]);
  await login(carol);
  assert.ok(!leaks(await value("select public.admin_content_detail('review',$1)", [g])));
  assert.ok(!leaks(await value("select public.admin_content_list('review','')")));
  await db.exec("reset role");
  await exec("update archive.profiles set admin=false where id=$1", [carol]);
  const cols = (await exec("select attname from pg_attribute where attrelid='archive_visible.reviews'::regclass and attnum>0 and not attisdropped")).map((r) => r.attname);
  assert.ok(!cols.includes("guest_hash"));
  assert.ok(cols.includes("owner"));
  // 다시 만든 뷰의 옵션·권한이 018에서 함께 만든 형제 뷰와 같음
  const views = Object.fromEntries((await exec(
    "select relname, coalesce(array_to_string(reloptions,','),'') opts, coalesce(relacl::text,'') acl, relowner::int owner from pg_class where relnamespace='archive_visible'::regnamespace and relkind='v'",
  )).map((r) => [r.relname, r]));
  for (const name of ["reviews", "review_sections", "review_comments"])
    assert.deepEqual({ ...views[name], relname: "" }, { ...views.messages, relname: "" });
  assert.deepEqual({ ...views.cards, relname: "" }, { ...views.scenario_covers, relname: "" });
  assert.equal(views.reviews.opts, "check_option=local");
  await clearGuests();
});
test("키워드 제안·중복 방지, 관리자 승인과 시나리오 저장", async () => {
  await login(alice);
  await exec("select public.suggest_keyword('추리가 즐거워요','긍정')");
  await assert.rejects(
    exec("select public.suggest_keyword('추리가즐거워요','긍정')"),
  );
  await assert.rejects(exec("select public.moderation()"));
  await db.exec("reset role");
  await exec("update archive.profiles set admin=true where id=$1", [alice]);
  await login(alice);
  let mod = await value("select public.moderation()");
  let k = mod.tags.find((k) => !k.approved);
  await exec("select public.resolve_keyword($1,'approve')", [k.id]);
  assert.ok(
    (await value("select public.scenario_detail(1)")).keywords.some(
      (t) => t.id === k.id,
    ),
  );
  let s = await value(
    "select public.save_scenario_info(null,'새 시나리오','기타',3,'공개 소개',2,array['숲','숲'])",
  );
  assert.deepEqual(
    (await value("select public.scenario_detail($1)", [s])).card.tags,
    ["숲"],
  );
  await login(bob);
  await assert.rejects(
    exec(
      "select public.save_scenario_info($1,'수정','기타',3,'소개',2,array[]::text[])",
      [s],
    ),
  );
});
test("삭제 후 통계·관계 제거 및 쓰기 요청 제한", async () => {
  await login(alice);
  await exec("select public.remove_review($1)", [rid]);
  const d = await value("select public.scenario_detail(1)");
  assert.equal(d.card.review_count, 0);
  assert.equal(d.card.rating, null);
  assert.ok(d.keywords.every((k) => !k.hits));
  await login(bob);
  for (let i = 0; i < 7; i++)
    await exec("select public.profile_save('닉네임')");
  await assert.rejects(exec("select public.profile_save('닉네임')"), /잠시 후/);
});

test("부분 스포일러 독립 조회·수정·삭제 및 시나리오별 HO 검증", async () => {
  await login(alice);
  const save=(sid,id,role,ho,sections)=>value(
    "select public.save_review_sections($1,$2,'작성자',$3,'제목','공개 감상',false,jsonb_build_object('overall',4),'{}',$4,$5)",
    [sid,id,role,ho,sections]);
  for(const args of [[1,null,'PL',5],[2,null,'PL',1]])
    await assert.rejects(save(...args,[]),/HO/);
  const id=await save(1,null,'PL',4,['첫 비밀','둘째 비밀']);
  let [row]=await value('select public.review_list(1)');
  assert.equal(row.ho,4);
  assert.equal(row.body,'공개 감상');
  assert.doesNotMatch(JSON.stringify(row),/비밀/);
  const [first,second]=row.section_ids;
  await db.exec('reset role;set role anon');
  assert.equal(await value('select public.open_review_section($1)',[second]),'둘째 비밀');
  assert.equal(await value('select public.open_review_section($1)',[first]),'첫 비밀');
  await login(bob);
  await assert.rejects(save(1,id,'PL',1,['수정']),/본인/);
  await login(alice);
  await value("select public.save_titled_review(1,$1,'작성자','KP','제목','감상',true,jsonb_build_object('overall',4),'{}',1,array['새 내용'],array['HO3의 은닉 스포일러'])",[id]);
  [row]=await value('select public.review_list(1)');
  assert.equal(row.ho,1);
  assert.equal(row.section_titles,null);
  assert.deepEqual((await value("select public.open_review($1)",[id])).section_titles,['HO3의 은닉 스포일러']);
  await value("select public.save_titled_review(1,$1,'작성자','PL','제목','감상',false,jsonb_build_object('overall',4),'{}',1,array['새 내용'],array['HO3의 은닉 스포일러'])",[id]);
  [row]=await value('select public.review_list(1)');
  assert.deepEqual(row.section_titles,['HO3의 은닉 스포일러']);
  assert.doesNotMatch(JSON.stringify(row),/새 내용/);
  assert.equal(row.section_ids.length,1);
  assert.equal(await value('select public.open_review_section($1)',[first]),null);
  await exec('select public.remove_review($1)',[id]);
  assert.equal(await value('select public.open_review_section($1)',row.section_ids),null);
});

test("OAuth 회원의 리뷰와 완주자 토론, OTP 세션 분리", async()=>{
 await login(bob,"oauth");
 assert.ok(await value("select public.me()"));
 const id=await write();
 assert.equal((await value("select public.review_list(1,true)")).find(r=>r.id===id).guest,false);
 assert.equal(await value("select public.room_read(3)"),null);
 await exec("select public.room_join(3,true)");
 await exec("select public.room_post(3,'OAuth 회원 메시지')");
 assert.ok((await value("select public.room_read(3)")).some(m=>m.body==="OAuth 회원 메시지"));
 await login(bob,"otp");
 assert.equal(await value("select public.me()"),null);
 await assert.rejects(exec("select public.room_read(3)"));
});

test("기본·개인 태그 관리 권한, 공개 범위, 삭제 후 리뷰 보존", async () => {
  await login(alice, "oauth");
  const saveTag = (shared, id, label, icon = "🎭") =>
    value("select public.save_tag($1,$2,$3,$4)", [shared, id, label, icon]);
  const removeTag = (shared, id) =>
    value("select public.delete_tag($1,$2)", [shared, id]);
  const choices = async () => (await value("select public.scenario_detail(2)")).keywords;
  const createReview = (id, tags) => value(
    "select public.save_titled_review(2,$1,'탐사자','PL','제목','공개 후기',false,jsonb_build_object('overall',4),$2,null,'{}','{}')",
    [id, tags]
  );
  const shared = await saveTag(true, null, "연극 같은 장면");
  const personal = await saveTag(false, null, "내 명장면");
  await saveTag(false, personal, "내 명장면 수정", "🎬");
  await saveTag(true, shared, "무대 연출", "🎪");
  await login(bob);
  assert.ok(!(await choices()).some(t => t.id === personal));
  await assert.rejects(saveTag(true, null, "무단 등록"), /관리자/);
  await assert.rejects(removeTag(true, shared), /관리자/);
  await assert.rejects(saveTag(false, personal, "무단 수정"), /관리할 수 없는/);
  await assert.rejects(removeTag(false, personal), /관리할 수 없는/);
  await assert.rejects(createReview(null, [personal]), /유효하지/);
  const bobTag = await saveTag(false, null, "내 명장면 수정");
  await login(alice);
  await assert.rejects(saveTag(true, bobTag, "무단 수정"), /관리할 수 없는/);
  const id = await createReview(null, [shared, personal]);
  await login(bob);
  const visible = (await choices()).find(t => t.id === personal);
  assert.deepEqual([visible.label, visible.icon, visible.selectable], ["내 명장면 수정", "🎬", false]);
  assert.ok(!(await value("select public.managed_tags(false)")).some(t => t.id === personal));
  await assert.rejects(createReview(null, [personal]), /유효하지/);
  await db.exec("reset role; select set_config('request.jwt.claims','{}',false); set role anon");
  assert.equal((await choices()).find(t => t.id === personal).hits, 1);
  await assert.rejects(removeTag(false, personal), /permission denied/);
  await login(alice, "otp");
  await assert.rejects(removeTag(false, personal), /회원/);
  await login(alice);
  await removeTag(false, personal);
  await removeTag(true, shared);
  assert.ok(!(await value("select public.managed_tags(false)")).some(t => t.id === personal));
  await assert.rejects(createReview(null, [personal]), /유효하지/);
  await createReview(id, [shared, personal]);
  assert.equal((await choices()).find(t => t.id === personal).selectable, false);
  const review = (await value("select public.review_list(2)")).find(t => t.id === id);
  assert.equal(review.body, "공개 후기");
  assert.deepEqual(review.tags.sort(), [shared, personal].sort());
});

test("관리자만 빈 시나리오 삭제, 리뷰·방 참여 보호", async () => {
  await login(alice);
  const id = await value("select public.save_scenario_info(null,'삭제 테스트','기타',2,'소개',0,'{}')");
  await login(bob);
  await assert.rejects(exec("select public.delete_scenario($1)", [id]), /관리자/);
  await login(alice);
  await assert.rejects(exec("select public.delete_scenario(2)"), /리뷰 또는/);
  await assert.rejects(exec("select public.delete_scenario(3)"), /완주자 방/);
  await exec("select public.delete_scenario($1)", [id]);
  assert.equal(await value("select public.scenario_detail($1)", [id]), null);
  assert.ok((await value("select public.review_list(2)")).length);
});

test("RLS 단독 검증 · 테이블 권한이 있어도 타인 태그·기본 태그 변경 차단", async () => {
  await login(bob);
  await db.exec("begin; reset role; grant usage on schema archive to authenticated; grant select,update on archive.keywords to authenticated; set role authenticated");
  try {
    const rows = await exec("update archive.keywords set icon='🎲' returning owner");
    assert.ok(rows.length);
    assert.ok(rows.every(r => r.owner === bob));
    await assert.rejects(exec("update archive.keywords set owner=null"), /row-level security/);
  } finally { await db.exec("rollback"); }
});

test("대표 이미지 등록·유지·교체·복원 및 관리자 권한", async () => {
  const image = "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const save = (s, bytes) => value(
    "select public.save_scenario_info($1,'표지 테스트','CoC',2,'소개',0,'{}',$2)",
    [s, bytes]
  );
  const card = async id => (await value("select public.scenario_detail($1)", [id])).card;
  await login(bob);
  await assert.rejects(save(null, image), /관리자/);
  await login(alice);
  const id = await save(null, image);
  const revision = (await card(id)).cover_revision;
  assert.ok(revision);
  await save(id, null);
  assert.equal((await card(id)).cover_revision, revision);
  await db.exec("reset role;set role anon");
  assert.equal(await value("select public.scenario_cover($1,$2)", [id, revision]), image);
  await assert.rejects(save(id, ""), /permission denied/);
  await login(alice);
  await assert.rejects(save(id, "Zm9v"));
  assert.equal((await card(id)).cover_revision, revision);
  await save(id, image);
  assert.notEqual((await card(id)).cover_revision, revision);
  await save(id, "");
  assert.equal((await card(id)).cover_revision, null);
});

test("하트 중복·취소·사용자별 상태와 비로그인 수량", async () => {
  await login(bob,"oauth");
  const id = await write();
  const like = wanted => value("select public.set_review_like($1,$2)",[id,wanted]);
  const feed = async () => (await value("select public.review_feed(1)")).find(r => r.id === id);
  assert.equal((await like(true)).likes,1);
  assert.equal((await like(true)).likes,1);
  assert.equal((await feed()).liked,true);
  await login(alice);
  assert.equal((await feed()).liked,false);
  assert.equal((await like(false)).likes,1);
  assert.equal((await like(true)).likes,2);
  assert.equal((await like(false)).likes,1);
  await db.exec("reset role;select set_config('request.jwt.claims','{}',false);set role anon");
  assert.equal((await feed()).likes,1);
  assert.equal((await feed()).liked,false);
  await assert.rejects(like(true), /permission denied/);
  await login(alice,"otp");
  await assert.rejects(like(true), /회원/);
});

test("스포일러 보호, 댓글·답글 CRUD, 부모 삭제 보존 및 리뷰 삭제 정리", async () => {
  await login(bob,"oauth");
  const id = await write();
  const other = await write();
  const save = (c,parent,body,r=id) => value("select public.save_review_comment($1,$2,$3,$4)",[r,c,parent,body]);
  const remove = c => value("select public.remove_review_comment($1,$2)",[id,c]);
  const list = () => value("select public.review_thread($1,true)",[id]);
  const feed = async () => (await value("select public.review_feed(1)")).find(r=>r.id===id);
  const root = await save(null,null,"숨겨진 댓글");
  await save(root,null,"숨겨진 수정 댓글");
  await login(alice);
  await assert.rejects(save(root,null,"타인 수정"), /본인/);
  await assert.rejects(remove(root), /본인/);
  const reply = await save(null,root,"숨겨진 답글");
  await save(reply,null,"수정한 답글");
  await assert.rejects(save(null,root,"다른 리뷰",other), /답글/);
  await assert.rejects(save(null,null," "), /2000/);
  await db.exec("reset role;select set_config('request.jwt.claims','{}',false);set role anon");
  const summary = await feed();
  assert.equal(summary.comments,2);
  assert.equal(summary.title,null);
  assert.equal(summary.body,null);
  assert.doesNotMatch(JSON.stringify(summary),/숨겨진|비밀|수정한 답글/);
  await assert.rejects(value("select public.review_thread($1)",[id]), /먼저/);
  await assert.rejects(save(null,null,"익명"), /permission denied/);
  assert.equal((await list())[1].body,"수정한 답글");
  await login(bob);
  await remove(root);
  assert.equal((await feed()).comments,1);
  assert.equal((await list())[0].body,null);
  assert.equal((await list())[1].parent,root);
  await assert.rejects(remove(reply), /본인/);
  await login(alice);
  await remove(reply);
  assert.deepEqual(await list(),[]);
  assert.equal((await feed()).comments,0);
  const lastRoot = await save(null,null,"마지막 댓글");
  await save(null,lastRoot,"마지막 답글");
  await value("select public.set_review_like($1,true)",[id]);
  await login(bob);
  await value("select public.remove_review($1)",[id]);
  await db.exec("reset role");
  for (const table of ["review_comments","review_likes"])
    assert.equal(Number(await value("select count(*) from archive."+table+" where rid=$1",[id])),0);
});

test("RLS 직접 접근에서도 다른 회원의 댓글·좋아요 변경 차단", async () => {
  await login(bob);
  const id = await write();
  await value("select public.save_review_comment($1,null,null,'보호된 댓글')",[id]);
  await value("select public.set_review_like($1,true)",[id]);
  await login(alice);
  await db.exec("begin;reset role;grant usage on schema archive to authenticated;grant select,update,delete on archive.review_comments,archive.review_likes to authenticated;set role authenticated");
  try {
    assert.deepEqual(await exec("update archive.review_comments set body='수정' where rid=$1 returning id",[id]),[]);
    assert.deepEqual(await exec("delete from archive.review_likes where rid=$1 returning rid",[id]),[]);
  } finally { await db.exec("rollback"); }
});

test("관리자 범위 저장·입력 검증 및 검색 태그와 독립된 HO", async()=>{
  const save=(s,min,max,low,high,link,modes=[])=>value(
    "select public.save_scenario_info($1,'범위 테스트','CoC',$3,'소개',0,array['은닉 HO'],null,$2,$7,$4,$5,null,10,'라이터','번역명','한 줄 문구',$6)",
    [s,min,max,low,high,JSON.stringify(link ? [{name:"BOOTH",url:link},{name:"X",url:"https://example.com/post"}] : []),modes]);
  await login(alice);
  const url='https://example.com/scenario/1';
  const id=await save(null,2,4,6,8,url);
  const card=(await value("select public.scenario_detail($1)",[id])).card;
  assert.deepEqual([card.pl_min,card.players,card.voice_min,card.voice_max,card.text_min,card.text_max,card.ho_scope],[2,4,6,8,null,10,'has_private']);
  assert.equal(card.writer,'라이터');
  assert.deepEqual(card.links,[{name:"BOOTH",url},{name:"X",url:"https://example.com/post"}]);
  assert.equal(card.translation,"번역명");
  assert.equal(card.catchphrase,"한 줄 문구");
  assert.ok(!('genre' in card));
  await assert.rejects(save(id,4,2,6,8,url));
  await assert.rejects(save(id,2,4,10,8,url));
  await assert.rejects(save(id,2,4,6,8,url,['solo']));
  for (const bad of ['javascript:alert(1)','https://','https://host:70000','ftp://host/a'])
    await assert.rejects(save(id,2,4,6,8,bad));
  const review=await value("select public.save_review_sections($1,null,'후기','KP','제목','본문',false,jsonb_build_object('overall',4),'{}',4,'{}')",[id]);
  assert.equal((await value("select public.review_list($1)",[id])).find(r=>r.id===review).ho,4);
  await save(id,1,1,null,null,null,['taiman']);
  const updated=(await value("select public.scenario_detail($1)",[id])).card;
  assert.equal(updated.voice_min,null);
  assert.deepEqual(updated.links,[]);
  assert.equal(updated.ho_scope,'has_private');
  await login(bob); await assert.rejects(save(id,1,2,2,4,url),/관리자/);
});

test("PL과 GM 작성·조회, 독립적인 대표 평점 및 GM 전용 평가", async () => {
  await login(bob);
  const save = (side, points) => value(
    "select public.save_titled_review(5,null,'작성자',$1,'후기','본문',false,$2,'{}',null,'{}','{}')",
    [side,JSON.stringify(points)]);
  await assert.rejects(save("PL",{}), /전체 만족도/);
  await assert.rejects(save("PL",{overall:3.25}));
  const detail = () => value("select public.scenario_detail(5)");
  const doc = (await detail()).criteria.find(k => k.kp_only).id;
  await assert.rejects(save("PL",{overall:4,[doc]:5}), /평가 항목/);
  const pc = await save("PL",{overall:2.5});
  const kp = await save("KP",{overall:4.5,[doc]:1});
  const rows = await value("select public.review_feed(5)");
  assert.equal(rows.find(r=>r.id===pc).rating,2.5);
  assert.equal(rows.find(r=>r.id===kp).rating,4.5);
  const d=await detail();
  assert.equal(d.card.rating,3.5);
  assert.equal(d.criteria.find(k=>k.kp_only).average,1);
  assert.ok(d.criteria.filter(k=>!k.kp_only).every(k=>k.average===null));
});

test("새 0점 거부 및 과거 0점 수정 보존", async () => {
  const actor = crypto.randomUUID();
  await db.exec("reset role");
  await exec("insert into auth.users values($1)",[actor]);
  await login(actor);
  await value("select public.profile_save('평가 테스트')");
  const save=(id,role,points)=>value(
    "select public.save_titled_review(6,$1,'탐사자',$2,'제목','내용',false,$3,'{}',null,'{}','{}')",
    [id,role,JSON.stringify(points)]);
  const read=()=>value("select public.scenario_detail(6)");
  const [story,freedom,,,doc]=(await read()).criteria;
  await assert.rejects(save(null,"PL",{overall:0}),/0.5점/);
  await assert.rejects(save(null,"KP",{overall:1,[doc.id]:0}),/0.5점/);
  const id=await save(null,"PL",{overall:0.5,[story.id]:1.5});
  await db.exec("reset role");
  await exec("update archive.reviews set overall=0 where id=$1",[id]);
  await exec("update archive.scores set score=0 where rid=$1",[id]);
  await login(actor);
  await save(id,"PL",{overall:0,[story.id]:0});
  const [row]=await value("select public.review_feed(6)");
  assert.deepEqual([row.rating,row.points[story.id],row.points[freedom.id]],[0,0,undefined]);
  await assert.rejects(save(id,"PL",{overall:0,[freedom.id]:0}),/0.5점/);
});

test("댓글 관리 권한, 복수 신고 일괄 처리, 원문 복구와 영구 삭제", async () => {
  const third = crypto.randomUUID();
  await db.exec("reset role");
  await exec("insert into auth.users values($1)",[third]);
  await exec("update archive.profiles set admin=(id=$1)",[alice]);
  await login(bob);
  const review = await write();
  const save = (parent,body) => value("select public.save_review_comment($1,null,$2,$3)",[review,parent,body]);
  const root = await save(null,"댓글 원문");
  const reply = await save(root,"답글 원문");
  const moderate = (c,decision,content=null,reason=null,original=null) =>
    value("select public.moderate_comment($1,$2,$3,$4,$5)",[c,decision,content,reason,original]);
  const report = () => value("select public.report_comment($1,'접수 사유')",[root]);
  const inbox = () => value("select public.comment_moderation()");
  const thread = () => value("select public.review_thread($1,true)",[review]);
  await assert.rejects(inbox());
  await assert.rejects(moderate(root,"purge"));
  await assert.rejects(exec("delete from archive.comment_audit"));
  await login(third);
  await exec("select public.profile_save('신고자')");
  await assert.rejects(value("select public.remove_review_comment($1,$2)",[review,root]));
  await assert.rejects(value("select public.save_review_comment($1,$2,null,'변경')",[review,root]));
  await report();
  await login(alice);
  await report();
  await moderate(root,"dismiss");
  assert.deepEqual((await inbox())[0].reports.map(r=>r.status),["dismiss","dismiss"]);
  await login(third); await report(); await login(alice);
  await moderate(root,"edit","수정문",null,"댓글 원문");
  await moderate(reply,"edit","답글 수정",null,"답글 원문");
  await assert.rejects(moderate(root,"edit","오래된 변경",null,"댓글 원문"));
  let item=(await inbox()).find(x=>x.cid===root);
  assert.equal(item.reports[0].status,"edit");
  assert.equal(item.history[0].actor,alice);
  assert.equal(item.history[0].before_body,"댓글 원문");
  assert.equal(item.history[0].after_body,"수정문");
  assert.ok(item.history[0].created_at);
  assert.ok((await thread()).every(c=>c.admin_edited));
  await moderate(root,"hide",null,"숨김 사유");
  await db.exec("set role anon");
  let hidden=(await thread())[0];
  assert.equal(hidden.body,null); assert.equal(hidden.nickname,null); assert.ok(hidden.admin_hidden);
  assert.equal((await thread())[1].body,"답글 수정");
  await assert.rejects(inbox());
  await login(bob);
  await assert.rejects(value("select public.save_review_comment($1,$2,null,'변경')",[review,root]));
  await login(alice); await moderate(root,"restore");
  assert.equal((await thread())[0].body,"수정문");
  await moderate(root,"purge");
  assert.deepEqual((await thread()).map(c=>[c.id,c.parent,c.body]),[[reply,null,"답글 수정"]]);
  item=(await inbox()).find(x=>x.cid===root);
  assert.equal(item.history.length,1);
  assert.equal(item.history[0].action,"purge");
  assert.ok(item.reports.every(r=>r.reason===null && r.status==="purge"));
  for(const phrase of ["댓글 원문","수정문","숨김 사유","접수 사유"])
    assert.ok(!JSON.stringify(item).includes(phrase));
  await assert.rejects(moderate(root,"restore"));
  await moderate(reply,"hide",null,"답글 사유");
  assert.equal((await thread())[0].admin_hidden,true);
  await moderate(reply,"restore");
  await moderate(reply,"purge");
  assert.equal((await thread()).length,0);
});

test("신고 접수함의 관리자 리뷰 수정·삭제 및 일반 사용자 차단",async()=>{
  const author=crypto.randomUUID(), manager=crypto.randomUUID();
  await db.exec("reset role");await exec("insert into auth.users values($1),($2)",[author,manager]);
  await login(manager);await value("select public.profile_save('관리 담당자')");
  await db.exec("reset role");await exec("update archive.profiles set admin=true where id=$1",[manager]);
  await login(author);await value("select public.profile_save('리뷰 작성자')");
  const r=await write();
  const read=()=>value("select public.reported_review($1)",[r]);
  const act=(decision,snapshot,changes=null)=>value("select public.handle_review_report($1,$2,$3,$4)",
    [r,decision,JSON.stringify(snapshot),JSON.stringify(changes)]);
  await login(manager);
  await assert.rejects(read(),/대기/);
  await value("select public.report_item($1,null,'신고')",[r]);
  await value("select public.save_review_comment($1,null,null,'답변')",[r]);
  const snap=await read();
  assert.equal(snap.comments,1);
  await login(author);
  await assert.rejects(read(),/관리자/);
  await assert.rejects(act("delete",snap),/관리자/);
  await login(manager);
  await assert.rejects(act("edit",{...snap,title:"과거 제목"},snap),/변경/);
  await act("edit",snap,{...snap,title:"수정된 제목",body:"수정된 본문"});
  assert.equal((await value("select public.open_review($1)",[r])).body,"수정된 본문");
  const feed=(await value("select public.review_feed(1)")).find(v=>v.id===r);
  assert.ok(feed.admin_edited);assert.equal(feed.rating,4.5);assert.equal(feed.body,null);
  assert.ok(!(await value("select public.moderation()")).reports.some(v=>v.rid===r));
  const reporter=crypto.randomUUID();
  await db.exec("reset role");await exec("insert into auth.users values($1)",[reporter]);
  await login(reporter);await value("select public.profile_save('신고자 2')");
  await value("select public.report_item($1,null,'후속 신고')",[r]);
  await login(manager);await act("delete",await read());
  assert.ok(!(await value("select public.review_feed(1)")).some(v=>v.id===r));
  assert.ok(!(await value("select public.moderation()")).reports.some(v=>v.rid===r));
});

test("통합 콘텐츠 관리: 비공개 계층, 복구, 수정, 영구 삭제와 권한",async()=>{
  const author=crypto.randomUUID(),manager=crypto.randomUUID();
  await db.exec("reset role");await exec("insert into auth.users values($1),($2)",[author,manager]);
  await login(manager);await value("select public.profile_save('관리자')");
  await db.exec("reset role");await exec("update archive.profiles set admin=true where id=$1",[manager]);
  await login(manager);
  const s=await value("select public.save_scenario_info(null,'통합관리 검증','CoC',2,'소개',0,'{}')");
  await login(author);await value("select public.profile_save('참여자')");
  const r=await value("select public.save_titled_review($1,null,'참여자','PL','후기','내용',true,$2,'{}',null,array['비밀 내용'],array['비밀'])",[s,JSON.stringify({overall:4})]);
  const section=(await value("select public.review_list($1)",[s]))[0].section_ids[0];
  const c=await value("select public.save_review_comment($1,null,null,'댓글')",[r]);
  await value("select public.room_join($1,true)",[s]);
  await value("select public.room_post($1,'커뮤니티 글')",[s]);
  const m=(await value("select public.room_read($1)",[s]))[0].id;
  const get=(kind,id)=>value("select public.admin_content_detail($1,$2)",[kind,id]);
  const act=async(kind,id,action,changes={},snapshot)=>value("select public.admin_content_action($1,$2,$3,$4,$5)",[kind,id,action,JSON.stringify(snapshot??await get(kind,id)),JSON.stringify(changes)]);
  await assert.rejects(get("message",m),/관리자/);
  await assert.rejects(act("scenario",s,"purge",{},{}),/관리자/);
  await assert.rejects(value("select public.admin_content_list('review')"),/관리자/);
  await login(manager);
  for(const [kind,id] of [["scenario",s],["review",r],["comment",c],["message",m]]){
    assert.equal((await value("select public.admin_content_list($1,$2)",[kind,String(id)]))[0].id,id);
  }
  await act("review",r,"edit",{title:"새 제목",body:"새 본문",sections:[{id:section,title:"항목",body:"수정된 비밀"}]});
  await act("comment",c,"edit",{body:"새 댓글"});
  await act("message",m,"edit",{body:"새 커뮤니티 글"});
  assert.equal((await get("review",r)).title,"새 제목");
  await act("review",r,"hide");
  assert.equal((await value("select public.scenario_detail($1)",[s])).card.review_count,0);
  assert.equal(await value("select public.open_review_section($1)",[section]),null);
  assert.equal(await value("select public.open_review($1)",[r]),null);
  await assert.rejects(value("select public.review_thread($1,true)",[r]));
  await login(author);
  assert.deepEqual(await value("select public.review_feed(null,true)").then(xs=>xs.filter(x=>x.id===r)),[]);
  await assert.rejects(value("select public.remove_review($1)",[r]));
  await login(manager);await act("review",r,"restore");
  await act("message",m,"hide");await act("comment",c,"hide",{reason:"관리 사유"});
  await act("scenario",s,"hide");
  assert.ok(!(await value("select public.catalog()")).some(x=>x.id===s));
  assert.equal(await value("select public.scenario_detail($1)",[s]),null);
  await login(author);
  assert.equal(await value("select public.room_read($1)",[s]),null);
  await assert.rejects(value("select public.room_post($1,'숨긴 방 글')",[s]));
  await assert.rejects(value("select public.set_review_like($1,true)",[r]));
  await login(manager);await act("scenario",s,"restore");
  await login(author);
  assert.deepEqual(await value("select public.room_read($1)",[s]),[]);
  assert.equal((await value("select public.review_thread($1,true)",[r]))[0].body,null);
  await login(manager);await act("message",m,"restore");await act("comment",c,"restore");
  assert.equal((await get("message",m)).body,"새 커뮤니티 글");
  assert.equal((await get("comment",c)).body,"새 댓글");
  await act("comment",c,"purge");await act("message",m,"purge");await act("review",r,"purge");
  await login(author);
  const child=await value("select public.write_review($1,null,'참여자','PL','연결 후기','본문',false,$2,'{}')",[s,JSON.stringify({overall:3})]);
  await value("select public.save_review_comment($1,null,null,'남은 댓글')",[child]);
  await value("select public.room_post($1,'남은 메시지')",[s]);
  await login(manager);
  const impact=await get("scenario",s);
  assert.deepEqual([impact.reviews,impact.comments,impact.messages,impact.admissions],[1,1,1,1]);
  await act("scenario",s,"purge",{},impact);await assert.rejects(get("scenario",s));
  await assert.rejects(get("review",child));
});

// 리치 편집기 이후에도 화면의 저장 인자(reviewArgs)로 두 RPC를 이름 기반으로 그대로 호출할 수 있어야 합니다(PostgREST와 같은 방식).
async function callNamed(name, args) {
  const keys = Object.keys(args);
  const params = keys.map((k) => (k === "points" ? JSON.stringify(args[k]) : args[k]));
  return value(`select public.${name}(${keys.map((k, i) => `${k}=>$${i + 1}`).join(",")})`, params);
}
test("서식 편집기 저장 인자로 비회원(비밀번호)·회원 리뷰 저장, 마크다운 원문 보존", async () => {
  await clearGuests();
  const body = "## 장면\n\n**굵게** <script>alert(1)</script>\n\n- 목록";
  const input = { sid: 1, rid: null, nick: "서식손님", role: "PL", title: "서식 제목", body, hidden: false,
    points: { overall: 4 }, handout: null, sections: [{ title: "HO 비밀", body: "> 숨긴 *내용*" }], tags: [] };
  await anon("198.51.100.77");
  const g = await callNamed("guest_save_review", { ...reviewArgs(input), pw: "비밀번호1" });
  assert.ok(g);
  let row = (await value("select public.review_feed(1)")).find((r) => r.id === g);
  assert.equal(row.guest, true);
  assert.equal(row.title, "서식 제목");
  assert.equal(row.body, body);
  assert.deepEqual(row.section_titles, ["HO 비밀"]);
  assert.doesNotMatch(JSON.stringify(row), /숨긴/);
  assert.equal(await value("select public.open_review_section($1)", [row.section_ids[0]]), "> 숨긴 *내용*");
  // 수정: 틀린 비밀번호는 null, 맞으면 같은 id
  const edit = reviewArgs({ ...input, rid: g, body: "고친 **본문**", sections: [] });
  assert.equal(await callNamed("guest_save_review", { ...edit, pw: "틀림" }), null);
  assert.equal(await callNamed("guest_save_review", { ...edit, pw: "비밀번호1" }), g);
  row = (await value("select public.review_feed(1)")).find((r) => r.id === g);
  assert.equal(row.body, "고친 **본문**");
  assert.deepEqual(row.section_ids, []);
  assert.equal(await value("select public.guest_remove_review($1,$2)", [g, "비밀번호1"]), true);
  // 회원 경로(save_titled_review)도 같은 인자 이름으로 저장
  await login(alice);
  const m = await callNamed("save_titled_review", reviewArgs({ ...input, nick: "탐사자", hidden: true }));
  assert.equal((await value("select public.open_review($1)", [m])).body, body);
  await exec("select public.remove_review($1)", [m]);
  await clearGuests();
});
test("인라인 스포일러 블록: 비회원 저장 후 body에는 마커만, 섹션은 펼칠 때만 조회", async () => {
  await clearGuests();
  const publicBody = "공개 앞\n\n[[spoiler]]\n\n공개 뒤";
  const doc = reviewDoc("블록 제목", publicBody, [{ title: "HO2 정체", body: "**쌍둥이**였다" }]);
  const saved = splitReview(doc);
  assert.equal(saved.body, publicBody);
  const input = { sid: 1, rid: null, nick: "블록손님", role: "PL", ...saved, hidden: false,
    points: { overall: 3.5 }, handout: null, tags: [] };
  await anon("198.51.100.78");
  const g = await callNamed("guest_save_review", { ...reviewArgs(input), pw: "블록비번" });
  const row = (await value("select public.review_feed(1)")).find((r) => r.id === g);
  assert.equal(row.body, publicBody);
  assert.deepEqual(row.section_titles, ["HO2 정체"]);
  assert.doesNotMatch(JSON.stringify(row), /쌍둥이/);
  assert.equal(await value("select public.open_review_section($1)", [row.section_ids[0]]), "**쌍둥이**였다");
  // 다시 열어 저장해도 같은 값(수정 경로)
  const reopened = splitReview(reviewDoc(row.title, row.body, [{ title: "HO2 정체", body: "**쌍둥이**였다" }]));
  assert.deepEqual(reopened, saved);
  assert.equal(await callNamed("guest_save_review", { ...reviewArgs({ ...input, ...reopened, rid: g }), pw: "블록비번" }), g);
  assert.equal(await value("select public.guest_remove_review($1,$2)", [g, "블록비번"]), true);
  await clearGuests();
});

test("재미로 이름을 바꿔도 기존 리뷰 수정값과 시나리오 통계가 유지된다", async () => {
  await db.exec("reset role; begin");
  try {
    const actor = crypto.randomUUID();
    await exec("insert into auth.users values ($1)", [actor]);
    const cid = await value("select id from archive.criteria where active and label='재미'");
    await exec("update archive.criteria set label='행동의 자유도' where id=$1", [cid]);
    await login(actor);
    await value("select public.profile_save('탐사자')");
    const id = await write(null, { [cid]: 3.5 });
    const detail = () => value("select public.scenario_detail(1)");
    const criterion = async () => (await detail()).criteria.find(k => k.id === cid);
    const before = await criterion();
    await db.exec("reset role");
    await db.exec(await readFile("supabase/migrations/021_rename_freedom_to_fun.sql", "utf8"));
    await login(actor);
    const after = await criterion();
    assert.equal(after.label, "재미");
    assert.deepEqual([after.average, after.voters], [before.average, before.voters]);
    const reviews = await value("select public.review_list(1,true)");
    const existing = reviews.find(r => r.id === id);
    assert.equal(existing.points[cid], 3.5);
    await write(id, { ...existing.points, overall: existing.rating });
    assert.deepEqual(await criterion(), after);
    const fresh = await write(null, { [cid]: 0.5 });
    const unrated = await write(null, {});
    const updated = await value("select public.review_list(1,true)");
    assert.equal(updated.find(r => r.id === fresh).points[cid], 0.5);
    assert.equal(updated.find(r => r.id === unrated).points[cid] ?? null, null);
    assert.equal((await criterion()).voters, after.voters + 1);
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("관리자 메뉴 생성·이동 및 사용 건수 확인 후 기본 태그 전체 해제", async () => {
  const editor = () => value("select public.shared_tag_editor()");
  const save = (k, menu, create) => value("select public.save_shared_tag($1,'분류 이동 테스트','🎲',$2,$3)", [k, menu, create]);
  const remove = (k, uses) => value("select public.remove_shared_tag($1,$2)", [k, uses]);
  await login(alice);
  const k = await save(null, "플레이 분위기", true);
  const r = await value("select public.save_titled_review(2,null,'탐사자','PL','메뉴 검사','기록',false,'{\"overall\":4}', $1,null,'{}','{}')", [[1,k]]);
  await save(k, "긍정", false);
  const data = await editor();
  assert.ok(data.menus.includes("플레이 분위기"));
  assert.equal(data.tags.find(t => t.id === k).uses, 1);
  assert.equal((await value("select public.scenario_detail(2)")).keywords.find(t => t.id === k).kind, "긍정");
  await login(bob);
  await assert.rejects(editor(), /관리자/);
  await assert.rejects(save(k, "중립", false), /관리자/);
  await assert.rejects(remove(k, 1), /관리자/);
  await login(alice);
  await assert.rejects(remove(k, 0), /리뷰 수/);
  await remove(k, 1);
  const row = (await value("select public.review_feed(2,false)")).find(row => row.id === r);
  assert.deepEqual(row.tags,[1]);
  assert.equal(row.title,"메뉴 검사");
  assert.equal((await value("select public.scenario_detail(2)")).keywords.some(t => t.id === k),false);
});

test("회원은 자기 리뷰를 신고할 수 없고 다른 회원은 신고할 수 있다", async () => {
  await db.exec("reset role");
  const id = await value("insert into archive.reviews(sid,owner,guest,spoiler,nickname,role,title,body,overall) values(2,$1,false,false,'탐사자','PL','제목','본문',4) returning id", [alice]);
  await login(alice);
  const report = () => value("select public.report_item($1,null,'신고 기능 확인')", [id]);
  await assert.rejects(report(), /본인이 작성/);
  await login(bob);
  await report();
});

for (const provider of ["google", "custom:naver"]) {
  test(provider + " 모의 OAuth 탈퇴와 기록 보존", async () => {
    const user = crypto.randomUUID();
    async function authenticate(id) {
      const sid = crypto.randomUUID();
      await db.exec("reset role");
      await exec("insert into auth.sessions(id,user_id) values($1,$2)", [sid,id]);
      await login(id,"oauth",sid);
    }
    await db.exec("reset role");
    await exec("insert into auth.users values($1)",[user]);
    await authenticate(user);
    await value("select public.profile_save('탈퇴 검사')");
    const tag = await value("select public.save_tag(false,null,'탈퇴 키워드','🎲')");
    const r = await value("select public.save_titled_review(1,null,'옛 별명','PL','보존 제목','본문',false,'{\"overall\":4.5}', $1,null,'{}','{}')",[[1,tag]]);
    await value("select public.room_join(1,true)");
    await value("select public.room_post(1,'보존 대화')");
    await value("select public.set_scenario_like(1,true)");
    await value("select public.set_review_like($1,true)",[r]);
    await login(bob);
    await value("select public.set_review_like($1,true)",[r]);
    const comment = await value("select public.save_review_comment($1,null,null,'다른 사람 댓글')",[r]);
    await authenticate(user);
    await value("select public.save_review_comment($1,null,$2,'보존 답글')",[r,comment]);
    const card = async () => (await value("select public.catalog()")).find(c => c.id === 1);
    const before = await card();
    const cancelled = await value("select public.begin_withdrawal()");
    await value("select public.cancel_withdrawal($1)", [cancelled]);
    await assert.rejects(value("select public.finish_withdrawal($1)", [cancelled]), /만료/);
    const ticket = await value("select public.begin_withdrawal()");
    const finish = () => value("select public.finish_withdrawal($1)",[ticket]);
    await assert.rejects(finish(),/인증/);
    await authenticate(bob);
    await assert.rejects(finish(),/다른 계정/);
    await authenticate(user);
    await finish();
    await finish(); // lost-response retry
    assert.equal(await value("select public.withdrawal_completed($1)",[ticket]),true);
    await assert.rejects(value("select public.profile_save('복구 시도')"));
    await login(bob);
    const after = await card();
    assert.deepEqual([after.rating,after.review_count,after.scenario_likes],[before.rating,before.review_count,before.scenario_likes-1]);
    const row = (await value("select public.review_feed(1,false)")).find(x=>x.id===r);
    assert.deepEqual([row.nickname,row.title,row.guest,row.owned,row.likes,row.rating],["탈퇴한 사용자","보존 제목",false,false,1,4.5]);
    assert.ok(row.tags.includes(tag));
    const keyword = (await value("select public.scenario_detail(1)")).keywords.find(x=>x.id===tag);
    assert.deepEqual([keyword.personal,keyword.selectable],[true,false]);
    const thread = await value("select public.review_thread($1,false)",[r]);
    assert.equal(thread.length,2);
    assert.equal(thread.find(x=>x.parent===comment).nickname,"탈퇴한 사용자");
    await value("select public.room_join(1,true)");
    assert.ok((await value("select public.room_read(1)")).some(m=>m.body==="보존 대화" && m.nickname==="탈퇴한 사용자"));
    const fresh = crypto.randomUUID();
    await db.exec("reset role");
    await exec("insert into auth.users values($1)",[fresh]);
    await authenticate(fresh);
    await value("select public.profile_save('탈퇴 검사')");
    assert.equal((await value("select public.me()")).admin,false);
    await assert.rejects(value("select public.remove_review($1)",[r]),/본인/);
    await db.exec("reset role");
    assert.equal(await value("select count(*)::int from auth.sessions where user_id=$1",[user]),0);
  });
}

test("소셜 로그인이 없는 회원은 새 비밀번호 인증 세션에서 닉네임을 확인해 탈퇴", async () => {
  await db.exec("reset role; begin");
  try {
    const user = crypto.randomUUID(), sid = crypto.randomUUID(), other = crypto.randomUUID();
    await exec("insert into auth.users values($1)", [user]);
    await exec("insert into auth.sessions(id,user_id) values($1,$2),($3,$2)", [sid, user, other]);
    await login(user, "password", sid);
    await value("select public.profile_save('닉네임 탈퇴')");
    const r = await value("select public.save_titled_review(1,null,'닉네임 탈퇴','PL','남는 제목','본문',false,'{\"overall\":4}','{1}',null,'{}','{}')");
    const ticket = await value("select public.begin_withdrawal()");
    const sql = "select public.finish_withdrawal_by_nickname($1,$2)", finish = nick => value(sql, [ticket, nick]);
    await fails(sql, [ticket, "닉네임 탈퇴"], /비밀번호/);
    await login(user, "password", other);
    await fails(sql, [ticket, "닉네임 탈퇴"], /비밀번호/);
    await login(user, "oauth", sid);
    await fails(sql, [ticket, "닉네임 탈퇴"], /소셜/);
    const fresh = crypto.randomUUID();
    await db.exec("reset role");
    await exec("insert into auth.sessions(id,user_id) values($1,$2)", [fresh,user]);
    await login(user, "password", fresh, 3600);
    await fails(sql, [ticket, "닉네임 탈퇴"], /비밀번호/);
    await login(user, "password", fresh);
    await fails(sql, [ticket, "다른 이름"], /일치/);
    await finish("  닉네임 탈퇴 ");
    await finish("닉네임 탈퇴"); // lost-response retry
    assert.equal(await value("select public.withdrawal_completed($1)", [ticket]), true);
    await login(bob);
    const row = (await value("select public.review_feed(1,false)")).find(x => x.id === r);
    assert.deepEqual([row.nickname, row.title, row.owned], ["탈퇴한 사용자", "남는 제목", false]);
    await db.exec("reset role");
    assert.equal(await value("select count(*)::int from auth.users where id=$1", [user]), 0);
  } finally { await db.exec("rollback"); }
});

test("마지막 관리자 보호와 최종 확인 시 권한 재검사", async () => {
  await db.exec("reset role; begin");
  try {
    await exec("update archive.profiles set admin=(id=$1)",[alice]);
    const sid = crypto.randomUUID();
    await exec("insert into auth.sessions(id,user_id) values($1,$2)",[sid,alice]);
    await login(alice,"oauth",sid);
    await db.exec("savepoint guard");
    await assert.rejects(value("select public.begin_withdrawal()"), /관리자 권한/);
    await db.exec("rollback to guard; reset role");
    await exec("update archive.profiles set admin=true where id=$1",[bob]);
    await login(alice,"oauth",sid);
    const ticket=await value("select public.begin_withdrawal()");
    await db.exec("reset role");
    await exec("update archive.profiles set admin=false where id=$1",[bob]);
    const fresh=crypto.randomUUID();
    await exec("insert into auth.sessions(id,user_id) values($1,$2)",[fresh,alice]);
    await login(alice,"oauth",fresh);
    await assert.rejects(value("select public.finish_withdrawal($1)",[ticket]),/관리자 권한/);
  } finally { await db.exec("rollback"); }
});
