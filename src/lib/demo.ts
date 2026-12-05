import sample from "./sample.json";
import type { Review, Detail } from "./model";
const excerpts = [
  [
    "물결",
    "긴장감이 오래 남는 조사",
    "단서를 맞춰 갈 때마다 테이블에서 이야기가 자연스럽게 이어졌어요.",
  ],
  [
    "밤편지",
    "네 사람의 호흡이 좋았어요",
    "각자의 선택을 기다려 주는 팀과 함께하면 대화의 재미가 더 살아나요.",
  ],
  [
    "유리알",
    "진행 전 메모를 추천해요",
    "장면별로 예상 소요 시간을 적어 두니 쉬는 시간을 잡기 수월했어요.",
  ],
];
export const fixtures: Review[] = sample.cards.flatMap((c, i) =>
  excerpts
    .slice(0, [3, 2, 3, 1, 2, 1][i])
    .map(([nickname, title, body], j) => ({
      id: c.id * 10 + j,
      sid: c.id,
      nickname,
      title: c.id === 1 && j === 1 ? null : title,
      body: c.id === 1 && j === 1 ? null : body,
      role: j === 2 ? "KP" : "PL",
      created_at: new Date(Date.UTC(2026, 10, 20 + j, 10)).toISOString(),
      spoiler: c.id === 1 && j === 1,
      guest: false,
      owned: false,
      tags: j === 2 ? [1, 12] : j === 1 ? [5, 6] : [1, 6, 7],
      points: { 5: j === 1 ? 4 : 5, 8: j === 2 ? 4 : 5 },
      rating: j === 0 ? 5 : 4.5,
    })),
);
export function exampleDetail(id: number): Detail | undefined {
  const c = sample.cards.find((c) => c.id === id);
  if (!c) return;
  const rows = fixtures.filter((r) => r.sid === id);
  const rated = rows.flatMap(r => r.rating == null ? [] : [r.rating]);
  const criteria = sample.criteria.map((k) => {
    const values = rows.map((r) => r.points[k.id]).filter(score => score != null);
    return {
      ...k,
      voters: values.length,
      average: values.length
        ? values.reduce((a, b) => a + b, 0) / values.length
        : null,
    };
  });
  const keywords = sample.keywords
    .map((k) => ({
      ...k,
      hits: rows.filter((r) => r.tags.includes(k.id)).length,
    }))
    .sort((a, b) => b.hits - a.hits);
  return {
    card: {
      ...c,
      review_count: rows.length,
      rating_count: rated.length,
      rating: rated.length ? Math.round(rated.reduce((a,b) => a+b,0) / rated.length * 10) / 10 : null,
    },
    criteria,
    keywords,
  };
}
