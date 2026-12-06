import { get, writable } from "svelte/store";
import { demo, profile, rpc } from "./api";

export interface Notice {
  id: number;
  rid: number | null;
  sid: number | null;
  scenario: string | null;
  review_title: string | null;
  kind: "comment" | "reply" | "review_reply" | "inquiry_answer";
  actor: string;
  /** For review_reply: whose comment was answered; null once that comment is gone. */
  target: string | null;
  /** The comment's opening text, or for inquiry_answer the admin's answer. */
  excerpt: string | null;
  /** For inquiry_answer: what I sent. */
  detail?: string | null;
  spoiler: boolean;
  created_at: string;
  unread: boolean;
}

/** New notifications for the signed-in member, shown beside the My Page link. */
export const unreadNotices = writable(0);
/** For admins: inquiries not yet closed, shown beside the admin link. */
export const openInquiries = writable(0);

let seq = 0;
/** Re-reads the unread count; quietly zero for guests, demo mode or on errors. */
export async function refreshNotices() {
  const mine = ++seq;
  const me = get(profile);
  if (!me || get(demo)) { unreadNotices.set(0); openInquiries.set(0); return; }
  const [count, open] = await Promise.all([
    rpc<number>("notification_count").catch(() => 0),
    me.admin ? rpc<number>("admin_inquiry_count").catch(() => 0) : Promise.resolve(0),
  ]);
  if (mine === seq) { unreadNotices.set(count); openInquiries.set(open); }
}

export function noticeText(n: Notice) {
  if (n.kind === "inquiry_answer") return "관리자가 제보에 답변했습니다.";
  if (n.kind === "comment") return `${n.actor}님이 댓글을 남겼습니다.`;
  if (n.kind === "reply") return `${n.actor}님이 답글을 남겼습니다.`;
  return n.target ? `${n.actor}님이 ${n.target}님에게 답글을 남겼습니다.` : `${n.actor}님이 삭제된 댓글에 답글을 남겼습니다.`;
}
