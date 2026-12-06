import { test } from "node:test";
import assert from "node:assert/strict";
import { filterReviews, percent } from "../src/lib/model.ts";
const rows = [
  { id: 1, role: "PL", tags: [1, 2], rating: null },
  { id: 2, role: "KP", tags: [1], rating: 4 },
  { id: 3, role: "PL", tags: [2, 3], rating: 5 },
];
test("AND, OR, 역할 및 최신순 필터", () => {
  assert.deepEqual(
    filterReviews(rows, "", [1, 2], true, "new").map((r) => r.id),
    [1],
  );
  assert.deepEqual(
    filterReviews(rows, "PL", [1, 3], false, "new").map((r) => r.id),
    [3, 1],
  );
});
test("평점 내림차순, 미평가 제외 순서와 빈 분모", () => {
  assert.deepEqual(
    filterReviews(rows, "", [], true, "rating").map((r) => r.id),
    [3, 2, 1],
  );
  assert.equal(percent(0, 0), 0);
  assert.equal(percent(2, 3), 67);
});

import { byScenarioLikes, pickRecommended, toggleParty, matchesScenario, timeLabel, distributionUrl } from "../src/lib/scenario-search.ts";
const scenario = {title:"등대",system_name:"CoC",tags:["RP 중심","은닉 HO"],pl_min:2,players:4,hours:6,hours_max:8};
const match = (c,groups=[],tags=[],all=false,q="") => matchesScenario(c,q,groups,tags,all);
test("2–4PL 범위, 인원 복수 선택 및 5PL 경계",()=>{
  for (const n of ["2","3","4"]) assert.ok(match(scenario,[n]));
  assert.ok(match(scenario,["2","4"]));
  assert.ok(!match(scenario,["5"]));
  assert.ok(match({...scenario,players:6},["5"]));
});
test("솔로와 타이만 분리 및 기존 1PL 미분류",()=>{
  const one={...scenario,players:1,pl_min:1};
  for(const m of ["solo","taiman"]){
    assert.ok(!match(one,[m]));
    assert.ok(match({...one,one_modes:[m]},[m]));
    assert.ok(!match({...one,one_modes:[m]},[m==="solo"?"taiman":"solo"]));
  }
});
test("진행 방식별 참고 시간과 부분 범위",()=>{
  assert.equal(timeLabel(null,null),null);
  assert.equal(timeLabel(2,null),"2시간 이상");
  assert.equal(timeLabel(null,6),"최대 6시간");
  assert.equal(timeLabel(2,6),"2–6시간");
  assert.equal(distributionUrl(""),null);
  assert.equal(distributionUrl("https://example.com/a"),"https://example.com/a");
  assert.throws(()=>distributionUrl("javascript:alert(1)"));
});
test("태그 OR·AND와 검색어·인원 결합",()=>{
  const tags=["은닉 HO","레일로드"];
  assert.ok(match(scenario,["4"],tags,false,"등대"));
  assert.ok(!match(scenario,["4"],tags,true));
  assert.ok(match(scenario,["4"],scenario.tags,true));
  assert.ok(!match(scenario,["5"],tags));
  assert.ok(!match(scenario,["4"],tags,false,"우편국"));
});

test("작성 시각, 반응 수 동률, 별점 양방향과 미평가, GMPC 참여 판정", () => {
  const feed = [
    {id:3, created_at:"2026-01-01", role:"KP", ho:2, likes:3, comments:0, rating:null, tags:[1]},
    {id:1, created_at:"2026-03-01", role:"KP", likes:2, comments:3, rating:2.5, tags:[1,2]},
    {id:2, created_at:"2026-02-01", role:"PL", likes:3, comments:3, rating:4, tags:[2]}
  ];
  for (const [sort, expected] of Object.entries({
    new:[1,2,3], old:[3,2,1], likes:[2,3,1], comments:[1,2,3], rating:[2,1,3], low:[1,2,3]
  })) assert.deepEqual(filterReviews(feed,"",[],false,sort).map(r=>r.id), expected);
  assert.deepEqual(filterReviews(feed,"KP",[1],false,"likes").map(r=>r.id),[3,1]);
  assert.deepEqual(filterReviews(feed,"KP",[1,2],true,"comments").map(r=>r.id),[1]);
});

test("좋아요순 상위 3개는 동률일 때 등록일, ID 순이다", () => {
  const cards = [
    {id: 1, scenario_likes: 8},
    {id: 2, scenario_likes: 3, created_at: "2026-12-05"},
    {id: 3, scenario_likes: 3, created_at: "2026-12-05"},
    {id: 4, scenario_likes: 3, created_at: "2026-12-01"},
    {id: 5},
  ];
  assert.deepEqual([...cards].sort(byScenarioLikes).slice(0, 3).map(c => c.id), [1, 3, 2]);
});

test("추천 시나리오는 좋아요·별점·리뷰 기준으로 서로 다른 세 개를 고른다", () => {
  const cards = [
    {id: 1, scenario_likes: 9, rating: 4.9, review_count: 9},
    {id: 2, scenario_likes: 1, rating: 4.8, review_count: 3},
    {id: 5, scenario_likes: 0, rating: 5.0, review_count: 1},
    {id: 3, scenario_likes: 0, rating: 3.0, review_count: 7},
    {id: 4, scenario_likes: 2, rating: null, review_count: 0},
  ];
  assert.deepEqual(pickRecommended(cards).map(p => [p.card.id, p.reason]), [[1, "likes"], [2, "rating"], [3, "reviews"]]);
  assert.deepEqual(pickRecommended([cards[3]]).map(p => p.reason), ["likes"]);
});

test("리뷰 3개 이상인 시나리오가 없으면 별점이 가장 높은 시나리오를 고른다", () => {
  const cards = [
    {id: 1, scenario_likes: 5, rating: 3.0, review_count: 2},
    {id: 2, scenario_likes: 0, rating: 4.0, review_count: 1},
    {id: 3, scenario_likes: 0, rating: 4.5, review_count: 1},
  ];
  assert.equal(pickRecommended(cards).find(p => p.reason === "rating").card.id, 3);
});

test("1인·다인 전체는 인원수나 1인 구성과 상관없이 고른다", () => {
  const one = {...scenario, players: 1, pl_min: 1};
  assert.ok(match(one, ["one"]));
  assert.ok(match({...one, one_modes: ["taiman"]}, ["one"]));
  assert.ok(!match(one, ["multi"]));
  assert.ok(match(scenario, ["multi"]));
  assert.ok(match({...scenario, players: 8}, ["multi"]));
  assert.ok(!match(scenario, ["one"]));
  assert.ok(match({...scenario, pl_min: 1}, ["one"]) && match({...scenario, pl_min: 1}, ["multi"]));
});
test("줄 전체와 세부 인원은 서로를 해제한다", () => {
  assert.deepEqual(toggleParty(["2", "3", "solo"], "multi"), ["solo", "multi"]);
  assert.deepEqual(toggleParty(["multi", "taiman"], "4"), ["taiman", "4"]);
  assert.deepEqual(toggleParty(["one"], "taiman"), ["taiman"]);
  assert.deepEqual(toggleParty(["multi"], "multi"), []);
});
