import { createClient, type Session } from "@supabase/supabase-js";
import { writable, get } from "svelte/store";
import { exampleDetail, fixtures } from "./demo";
import sample from "./sample.json";
import type { Card, Detail, Profile, Review } from "./model";
const url = import.meta.env.PUBLIC_SUPABASE_URL;
const key = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const db =
  url && key
    ? createClient(url, key, { auth: { detectSessionInUrl: false, flowType:"pkce" } })
    : null;
export const session = writable<Session | null>(null),
  profile = writable<Profile | null>(null),
  cards = writable<Card[]>([]);
export const demo = writable(!db);
const authNeeded =
  "공개 견본입니다. 계정을 연결한 운영 환경에서 이용할 수 있습니다.";
export function client() {
  if (!db || get(demo)) throw Error(authNeeded);
  return db;
}
export function friendly(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (m.includes("duplicate key")) return "이미 등록한 항목입니다.";
  if (m.includes("Invalid login"))
    return "이메일 또는 비밀번호를 확인해 주세요.";
  if (m.includes("expired") || (m.includes("invalid") && m.includes("Token")))
    return "코드가 만료되었거나 올바르지 않습니다.";
  if (isRateLimited(e)) return rateLimited;
  if (m.includes("constraint")) return "입력 길이와 범위를 확인해 주세요.";
  return m;
}
export async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw Error(error.message);
  return data as T;
}
// 비회원 RPC는 "글 없음"과 "비밀번호 틀림"을 null/false 하나로 돌려줌.
// 요청 제한은 예외로 오므로 두 경우를 다른 문구로 안내.
export const guestDenied =
  "비밀번호가 맞지 않거나 글을 찾을 수 없어요. 비밀번호를 확인해 주세요.";
export const rateLimited =
  "요청이 많아 잠시 제한됐어요. 몇 분 뒤에 다시 시도해 주세요.";
export function isRateLimited(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return m.includes("요청이 많아요") || m.includes("잠시 후 다시 시도")
    || m.includes("rate limit");
}
export const guestCheck = (r: number, pw: string) =>
  rpc<boolean>("guest_check_review", { r, pw });
export const guestRemove = (r: number, pw: string) =>
  rpc<boolean>("guest_remove_review", { r, pw });
export async function refreshCards() {
  cards.set(
    get(demo)
      ? sample.cards.map((c) => exampleDetail(c.id)!.card)
      : await rpc<Card[]>("catalog"),
  );
}
export async function loadProfile() {
  const token = get(session)?.access_token;
  const p = token ? await rpc<Profile | null>("me") : null;
  if (token === get(session)?.access_token) profile.set(p);
}
export async function detail(id: number): Promise<Detail> {
  if (!get(demo)) {
    const d = await rpc<Detail>("scenario_detail", { s: id });
    if (d) {
      // Older deployments return labels without icon or selection metadata.
      d.keywords = d.keywords.map(k => ({
        ...k,
        icon: k.icon ?? sample.keywords.find(t => t.label === k.label)?.icon ?? "🏷️",
        selectable: k.selectable ?? true,
        personal: k.personal ?? false,
      }));
      return d;
    }
  } else {
    const data = exampleDetail(id);
    if (data) return data;
  }
  throw Error("시나리오를 찾을 수 없습니다.");
}
export function reviews(s: number | null, mine = false): Promise<Review[]> {
  return get(demo)
    ? Promise.resolve(mine ? [] : fixtures.filter((r) => r.sid === s))
    : rpc("review_feed", { s, mine });
}

export async function revealReview(
  id: number,
): Promise<{ title: string; body: string;section_titles?:(string|null)[] }> {
  if (get(demo) && id === 11)
    return (await import("./example-spoiler")).example;
  return rpc("open_review", { r: id });
}

export async function initializeCatalog() {
  if (db) {
    const { data, error } = await db.rpc("catalog");
    if (!error) {
      demo.set(false);
      cards.set(data as Card[]);
      return;
    }
    if (error.code !== "PGRST202") throw Error(error.message);
  }
  demo.set(true);
  await refreshCards();
}
