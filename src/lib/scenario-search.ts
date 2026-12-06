import type { Card } from "./model";

export const parties = [
  ["solo","솔로 (1PL)"], ["taiman","타이만 (1PL + GMPC)"], ["2","2PL"],
  ["3","3PL"], ["4","4PL"], ["5","5PL 이상"],
] as const;
export const structures = ["은닉 HO","시티형","레일로드","RP 중심","조사 중심","클로즈드","샌드박스"];
export function byScenarioLikes(a: Card, b: Card) {
  return (b.scenario_likes ?? 0) - (a.scenario_likes ?? 0)
    || Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? "")
    || b.id - a.id;
}

export function matchesScenario(c: Card, query: string, groups: string[], tags: string[], all: boolean) {
  const min = c.pl_min ?? c.players;
  const groupMatch = groups.some(g => {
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
