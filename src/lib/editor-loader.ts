// 툴바 정의와 편집기 지연 로딩. Tiptap은 import("./editor.ts") 청크에만 들어갑니다.
export type Tool = "heading" | "bold" | "italic" | "strike" | "quote" | "bullet" | "ordered" | "rule" | "spoiler";
export const toolLabels: Record<Tool, [string, string]> = {
  heading: ["소제목", "H"],
  bold: ["굵게", "B"],
  italic: ["기울임", "I"],
  strike: ["취소선", "S"],
  quote: ["인용", "❝"],
  bullet: ["목록", "•"],
  ordered: ["번호 목록", "1."],
  rule: ["구분선", "―"],
  spoiler: ["스포일러 블록 넣기: 본문 중간에 접히는 블록이에요. 독자가 펼칠 때만 보여요.", "스포일러 블록 넣기"],
};
export const toolsFor = {
  review: ["heading", "bold", "italic", "strike", "quote", "bullet", "ordered", "rule", "spoiler"] as Tool[],
  section: ["bold", "italic", "strike", "quote", "bullet"] as Tool[],
  page: ["heading", "bold", "italic", "strike", "quote", "bullet", "ordered", "rule"] as Tool[],
};
let pending: Promise<typeof import("./editor.ts")> | null = null;
export function loadEditor() {
  pending ??= import("./editor.ts").catch((e) => { pending = null; throw e; });
  return pending;
}
