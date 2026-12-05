// 편집기 스키마와 마크다운 변환. DOM 없이 동작하므로 node 테스트에서 그대로 검증합니다.
// 이 모듈은 Tiptap을 불러오므로 editor.ts(지연 로딩 청크)와 테스트에서만 import합니다.
import { Node, type AnyExtension, type JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import Heading from "@tiptap/extension-heading";
import Bold from "@tiptap/extension-bold";
import Italic from "@tiptap/extension-italic";
import Strike from "@tiptap/extension-strike";
import Blockquote from "@tiptap/extension-blockquote";
import { BulletList, OrderedList, ListItem } from "@tiptap/extension-list";
import HorizontalRule from "@tiptap/extension-horizontal-rule";
import HardBreak from "@tiptap/extension-hard-break";
import { createMarked } from "./markdown.ts";

export type Mode = "review" | "section";

// 첫 줄 = 후기 제목. 서식 없는 글자만 들어가고, 저장할 때 그대로 title로 보냅니다.
export const Title = Node.create({
  name: "title",
  content: "text*",
  marks: "",
  defining: true,
  parseHTML: () => [],
  renderHTML: () => ["p", { class: "editor-title", "data-placeholder": "후기 제목" }, 0],
});

const shared: AnyExtension[] = [Paragraph, Text, Bold, Italic, Strike, Blockquote, BulletList, ListItem, HardBreak];
export const schemaExtensions: Record<Mode, AnyExtension[]> = {
  review: [Document.extend({ content: "title block+" }), Title, ...shared,
    Heading.configure({ levels: [2] }), OrderedList, HorizontalRule],
  section: [Document, ...shared],
};

// 사용자가 친 글자가 서식으로 다시 해석되지 않게 이스케이프합니다.
// 기본 구현(encodeTextForMarkdown)은 <, >, &를 HTML 엔티티로 바꾸고 줄 맨 앞 블록 문법(1. - # ---)은 그대로 두므로 바꿔 끼웁니다.
// 링크·HTML·코드는 파서에서 꺼 두었으므로 [ ] 외의 해당 기호는 이스케이프하지 않습니다.
export function escapeText(text: string) {
  return text
    .replace(/([\\*_~[\]&])/g, "\\$1")
    .replace(/(^|\n)([ \t]*)([#>+\-=]|\d+(?=[.)]))/g, (m, start, space, mark) =>
      /\d/.test(mark) ? m + "\\" : start + space + "\\" + mark);
}

// 파싱·직렬화는 전체 서식 확장을 아는 매니저 하나로 하고, 섹션에 맞지 않는 노드는 coerce가 낮춥니다.
// (처리기가 없는 토큰은 MarkdownManager가 내용째 버리므로 섹션 전용 매니저를 따로 두지 않습니다.)
// 제목 노드는 마크다운으로 직렬화하지 않습니다(splitReview가 따로 꺼냄).
function createManager() {
  const m = new MarkdownManager({ marked: createMarked() as never, extensions: schemaExtensions.review.filter(e => e.name !== "title") });
  const target = m as unknown as { encodeTextForMarkdown?: unknown };
  if (typeof target.encodeTextForMarkdown !== "function")
    throw Error("@tiptap/markdown 내부 구조가 바뀌었습니다. escapeText 연결을 확인해 주세요.");
  target.encodeTextForMarkdown = escapeText;
  return m;
}
let shared_: MarkdownManager | undefined;
const get = () => (shared_ ??= createManager());

// 스키마에 없는 노드는 허용되는 노드로 낮춥니다(예: 섹션에 들어온 소제목 → 문단).
function coerce(nodes: JSONContent[] | undefined, mode: Mode): JSONContent[] {
  return (nodes ?? []).flatMap((node): JSONContent | JSONContent[] => {
    const content = node.content && coerce(node.content, mode);
    if (node.type === "heading")
      return mode === "review" ? { ...node, attrs: { level: 2 }, content } : { type: "paragraph", content };
    if (mode === "section" && node.type === "orderedList") return { type: "bulletList", content };
    if (mode === "section" && node.type === "horizontalRule") return { type: "paragraph", content: [{ type: "text", text: "---" }] };
    return content ? { ...node, content } : node;
  });
}
const emptyParagraph = (): JSONContent => ({ type: "paragraph" });

export function parseBlocks(markdown: string, mode: Mode): JSONContent[] {
  const blocks = coerce(get().parse(markdown ?? "").content, mode)
    .filter(b => !(b.type === "paragraph" && !b.content?.length));
  return blocks.length ? blocks : [emptyParagraph()];
}

export function serializeBlocks(blocks: JSONContent[]): string {
  return get().serialize({ type: "doc", content: blocks }).replace(/^\n+|\s+$/g, "");
}

// --- 리뷰 문서: 첫 줄 제목 + 나머지 본문 ---------------------------------------
export function reviewDoc(title: string, body: string): JSONContent {
  const heading = title ? [{ type: "text", text: title.replace(/\s*\n\s*/g, " ") }] : [];
  return { type: "doc", content: [{ type: "title", content: heading }, ...parseBlocks(body, "review")] };
}
const plain = (node: JSONContent | undefined): string =>
  node?.text ?? (node?.content ?? []).map(plain).join("");
export function splitReview(doc: JSONContent): { title: string; body: string } {
  const [first, ...rest] = doc.content ?? [];
  return first?.type === "title"
    ? { title: plain(first), body: serializeBlocks(rest) }
    : { title: "", body: serializeBlocks(doc.content ?? []) };
}

export const sectionDoc = (body: string): JSONContent => ({ type: "doc", content: parseBlocks(body, "section") });
export const sectionText = (doc: JSONContent) => serializeBlocks(doc.content ?? []);
