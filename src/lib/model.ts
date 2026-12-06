export interface Card {
  id: number;
  title: string;
  system_name: string;
  writer?: string | null;
  translation?: string | null;
  catchphrase?: string | null;
  links?: {name:string; url:string}[];
  players: number;
  voice_min?: number | null;
  voice_max?: number | null;
  text_min?: number | null;
  text_max?: number | null;
  pl_min?: number;
  one_modes?: string[];
  ho_scope?: string;
  intro: string;
  art: number;
  cover_revision?: string | null;
  tags: string[];
  scenario_likes?: number;
  created_at?: string;
  rating_count?: number;
  review_count: number;
  rating: number | null;
}
export interface Criterion {
  kp_only?: boolean;
  id: number;
  label: string;
  description: string;
  position: number;
  average: number | null;
  voters: number;
}
export interface Keyword {
  id: number;
  label: string;
  icon: string;
  selectable: boolean;
  personal: boolean;
  kind?: string; // 긍정 · 부정 · 중립
  hits: number;
}
export interface Activity {
  liked: boolean;
  likes: number;
  comments: number;
}
export interface ReviewComment {
  admin_hidden: boolean;
  admin_edited: boolean;
  id: number;
  parent: number | null;
  nickname: string | null;
  created_at: string;
  body: string | null;
  owned: boolean;
  /** Removed by its author or an admin. Older servers leave this out; then a null body means deleted. */
  deleted?: boolean;
  /** Marked as a spoiler: other readers get a null body until they open it. */
  spoiler?: boolean;
  /** The reply this one answered, when it answered a reply rather than the top-level comment. */
  reply_to?: number | null;
  /** That reply's author, shown as "@nickname"; null once that reply is gone. */
  reply_to_nickname?: string | null;
}
export interface Review extends Partial<Activity> {
  admin_edited?: boolean;
  legacy_points?: Record<string,number> | null;
  ho?: number | null;
  section_ids?: number[];
  section_titles?: (string|null)[];
  id: number;
  sid: number;
  nickname: string;
  role: string;
  created_at: string;
  spoiler: boolean;
  guest: boolean;
  owned: boolean;
  title: string | null;
  body: string | null;
  rating: number | null;
  tags: number[];
  points: Record<string, number>;
}
export interface Detail {
  card: Card;
  criteria: Criterion[];
  keywords: Keyword[];
}
export interface Message {
  id: number;
  category?: "general" | "tip" | "info";
  nickname: string;
  body: string;
  created_at: string;
  owned: boolean;
}
export interface Profile {
  nickname: string;
  admin: boolean;
}
export function filterReviews(
  rows: Review[],
  role: string,
  tags: number[],
  all: boolean,
  sort: string,
) {
  return rows
    .filter(
      (r) =>
        (!role || r.role === role) &&
        (!tags.length ||
          (all
            ? tags.every((t) => r.tags.includes(t))
            : tags.some((t) => r.tags.includes(t)))),
    )
    .sort((a, b) => {
      const time = Date.parse(b.created_at) - Date.parse(a.created_at);
      const newest = time || b.id - a.id;
      switch (sort) {
        case "old": return -newest;
        case "likes": return (b.likes ?? 0) - (a.likes ?? 0) || newest;
        case "comments": return (b.comments ?? 0) - (a.comments ?? 0) || newest;
        case "rating":
        case "low":
          if (a.rating == null || b.rating == null)
            return Number(a.rating == null) - Number(b.rating == null) || newest;
          return (sort === "low" ? a.rating - b.rating : b.rating - a.rating) || newest;
        default: return newest;
      }
    });
}
export function percent(hits: number, total: number) {
  return total ? Math.round((hits * 100) / total) : 0;
}
export function date(raw: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Seoul",
  }).format(new Date(raw));
}

export function reviewRole(role:string,ho?:number|null){
  const label = role === "KP" ? "GM" : role;
  return ho ? label + " · HO" + ho : label;
}
export interface SectionDraft {title:string;body:string}

// save_titled_review·guest_save_review에 보내는 인자. 이름이 RPC 매개변수와 같아야 합니다(PostgREST는 이름으로 호출).
// 비회원 저장은 여기에 pw를 더해 guest_save_review로 보냅니다. tests/database.test.js가 이 함수로 두 RPC를 직접 호출해 확인합니다.
export interface ReviewInput {
  sid: number; rid: number | null; nick: string; role: string;
  title: string; body: string; hidden: boolean;
  points: Record<string, number | undefined>; handout: number | null;
  sections: SectionDraft[]; tags: number[];
}
export function reviewArgs(input: ReviewInput) {
  return {
    s: input.sid,
    r: input.rid,
    nick: input.nick,
    side: input.role,
    heading: input.title,
    content: input.body,
    hidden: input.hidden,
    points: input.points,
    handout: input.handout,
    sections: input.sections.map(s => s.body),
    titles: input.sections.map(s => s.title),
    tags: input.tags,
  };
}

// My Page hands the scenario page one review to scroll to or edit, through sessionStorage.
export const openReviewKey = "session-note-open-review";
