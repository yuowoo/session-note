export type Kind = "scenario" | "review" | "comment" | "message";
export type Action = "edit" | "hide" | "restore" | "purge";
export const kindLabels: Record<Kind, string> = {
  scenario: "시나리오",
  review: "리뷰",
  comment: "댓글·대댓글",
  message: "완주자 커뮤니티",
};
export const actionLabels: Record<Action, string> = {
  edit: "수정",
  hide: "소프트 삭제",
  restore: "복구",
  purge: "영구 삭제",
};
export const kinds = Object.keys(kindLabels) as Kind[];
