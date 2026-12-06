import { get, writable } from "svelte/store";
import { demo, profile, rpc } from "./api";

export interface Notice {
  id: number;
  rid: number;
  sid: number;
  scenario: string;
  review_title: string | null;
  kind: "comment" | "reply" | "review_reply";
  actor: string;
  /** For review_reply: whose comment was answered; null once that comment is gone. */
  target: string | null;
  excerpt: string | null;
  spoiler: boolean;
  created_at: string;
  unread: boolean;
}

/** New notifications for the signed-in member, shown beside the My Page link. */
export const unreadNotices = writable(0);

let seq = 0;
/** Re-reads the unread count; quietly zero for guests, demo mode or on errors. */
export async function refreshNotices() {
  const mine = ++seq;
  if (!get(profile) || get(demo)) { unreadNotices.set(0); return; }
  try {
    const count = await rpc<number>("notification_count");
    if (mine === seq) unreadNotices.set(count);
  } catch { if (mine === seq) unreadNotices.set(0); }
}

export function noticeText(n: Notice) {
  if (n.kind === "comment") return `${n.actor}님이 댓글을 남겼습니다.`;
  if (n.kind === "reply") return `${n.actor}님이 답글을 남겼습니다.`;
  return n.target ? `${n.actor}님이 ${n.target}님에게 답글을 남겼습니다.` : `${n.actor}님이 삭제된 댓글에 답글을 남겼습니다.`;
}
