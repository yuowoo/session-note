import type { Card } from "./model";

export const parties = [
  ["solo","솔로 (1PL)"], ["taiman","타이만 (1PL + GMPC)"], ["2","2PL"],
  ["3","3PL"], ["4","4PL"], ["5","5PL 이상"],
] as const;
/** Browse filter rows. The row key ("one" / "multi") matches every scenario of that kind, whatever the count. */
export const partyRows = [
  { key: "one", label: "1인", all: "1인 전체", items: parties.slice(0, 2) },
  { key: "multi", label: "다인", all: "다인 전체", items: parties.slice(2) },
] as const;
export const partyFilterLabel = (key: string) =>
  partyRows.find(r => r.key === key)?.all ?? parties.find(([k]) => k === key)?.[1] ?? key;
/** Turning a row on clears its items, picking an item clears its row: both would match the same scenarios twice over. */
export function toggleParty(groups: string[], key: string) {
  if (groups.includes(key)) return groups.filter(g => g !== key);
  const row = partyRows.find(r => r.key === key || r.items.some(([k]) => k === key))!;
  const drop = row.key === key ? row.items.map(([k]) => k as string) : [row.key];
  return [...groups.filter(g => !drop.includes(g)), key];
}
export const structures = ["은닉 HO","시티형","레일로드","RP 중심","조사 중심","클로즈드","샌드박스"];
export function byScenarioLikes(a: Card, b: Card) {
  return (b.scenario_likes ?? 0) - (a.scenario_likes ?? 0)
    || Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? "")
    || b.id - a.id;
}

const byRating = (a: Card, b: Card) =>
  (b.rating ?? -1) - (a.rating ?? -1) || b.review_count - a.review_count || b.id - a.id;
const byReviews = (a: Card, b: Card) =>
  b.review_count - a.review_count || (b.rating ?? -1) - (a.rating ?? -1) || b.id - a.id;

export type Recommendation = { card: Card; reason: "likes" | "rating" | "reviews" };

/** Three different scenarios: the most liked, then the best rated (3+ reviews when possible), then the most reviewed of the rest. */
export function pickRecommended(cards: Card[]): Recommendation[] {
  const picks: Recommendation[] = [];
  const take = (reason: Recommendation["reason"], sorter: (a: Card, b: Card) => number, ok: (c: Card) => boolean) => {
    const card = cards.filter(c => ok(c) && !picks.some(p => p.card.id === c.id)).sort(sorter)[0];
    if (card) picks.push({ card, reason });
  };
  take("likes", byScenarioLikes, () => true);
  // A rating needs at least three reviews to count, unless no scenario has that many yet.
  const rated = (c: Card) => c.rating != null && !picks.some(p => p.card.id === c.id);
  const minReviews = cards.some(c => rated(c) && c.review_count >= 3) ? 3 : 0;
  take("rating", byRating, c => c.rating != null && c.review_count >= minReviews);
  take("reviews", byReviews, c => c.review_count > 0);
  return picks;
}

export function matchesScenario(c: Card, query: string, groups: string[], tags: string[], all: boolean) {
  const min = c.pl_min ?? c.players;
  const groupMatch = groups.some(g => {
    if (g === "one") return min === 1;
    if (g === "multi") return c.players >= 2;
    if (g === "solo" || g === "taiman") return min === 1 && !!c.one_modes?.includes(g);
    return g === "5" ? c.players >= 5 : min <= Number(g) && Number(g) <= c.players;
  });
  return (!groups.length || groupMatch)
    && (!tags.length || (all ? tags.every(t => c.tags.includes(t)) : tags.some(t => c.tags.includes(t))))
    && [c.title,c.translation,c.system_name,...c.tags].join(" ").toLowerCase().includes(query.trim().toLowerCase());
}
export function partyLabel(c: Card) {
  const min = c.pl_min ?? c.players;
  if (c.players === 1 && c.one_modes?.length) {
    return parties.filter(([key]) => c.one_modes?.includes(key)).map(([,label]) => label).join(" / ");
  }
  return (min === c.players ? c.players : min + "–" + c.players) + "PL";
}
export function timeLabel(min?: number | null, max?: number | null) {
  if (min == null && max == null) return null;
  if (min == null) return "최대 " + max + "시간";
  if (max == null) return min + "시간 이상";
  return (min === max ? min : min + "–" + max) + "시간";
}

export function distributionUrl(input: string) {
  if (!input.trim()) return null;
  try {
    if (/^https?:\/\//i.test(input.trim())) return new URL(input.trim()).href;
  } catch { /* Show the same validation message for malformed links. */ }
  throw new Error("유효한 HTTP 또는 HTTPS 배포 링크를 입력해 주세요.");
}
