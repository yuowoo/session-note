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
import { createMarked, splitByMarkers, escapeMarkerLines, SPOILER_MARKER } from "./markdown.ts";

export type Mode = "review" | "section" | "page";

// 첫 줄 = 후기 제목. 서식 없는 글자만 들어가고, 저장할 때 그대로 title로 보냅니다.
export const Title = Node.create({
  name: "title",
  content: "text*",
  marks: "",
  defining: true,
  parseHTML: () => [],
  renderHTML: () => ["p", { class: "editor-title", "data-placeholder": "후기 제목" }, 0],
});

// 본문 안의 스포일러 블록. 내용은 sections로, 제목 속성은 titles로 저장합니다.
// 문서 최상위에만 둘 수 있고(인용·목록·다른 블록 안에는 불가) 안에는 섹션 서식만 둡니다.
// 화면 표시(NodeView: 제목 입력칸·삭제 버튼)는 editor.ts에서 붙입니다.
export const SpoilerBlock = Node.create({
  name: "spoilerBlock",
  content: "(paragraph | blockquote | bulletList)+",
  defining: true,
  isolating: true,
  addAttributes: () => ({ title: { default: "" } }),
  parseHTML: () => [],
  renderHTML: () => ["div", { class: "spoiler-block" }, 0],
});

const shared: AnyExtension[] = [Paragraph, Text, Bold, Italic, Strike, Blockquote, BulletList, ListItem, HardBreak];
export const schemaExtensions: Record<Mode, AnyExtension[]> = {
  review: [Document.extend({ content: "title (block | spoilerBlock)+" }), Title, SpoilerBlock, ...shared,
    Heading.configure({ levels: [2] }), OrderedList, HorizontalRule],
  section: [Document, ...shared],
  // Site pages edited by admins: review formatting without the title line or spoiler blocks.
  page: [Document, ...shared, Heading.configure({ levels: [2] }), OrderedList, HorizontalRule],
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
  const m = new MarkdownManager({ marked: createMarked() as never, extensions: schemaExtensions.review.filter(e => e.name !== "title" && e.name !== "spoilerBlock") });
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
      return mode === "section" ? { type: "paragraph", content } : { ...node, attrs: { level: 2 }, content };
    if (mode === "section" && node.type === "orderedList") return { type: "bulletList", content };
    if (mode !== "review" && node.type === "spoilerBlock") return content ?? [];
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

// --- 리뷰 문서: 첫 줄 제목 + 본문 + 인라인 스포일러 블록 ------------------------------
export interface SectionValue { title: string; body: string }
export interface ReviewValue { title: string; body: string; sections: SectionValue[] }

const block = (body: string) => parseBlocks(body, "section");
const spoilerNode = (section: SectionValue): JSONContent =>
  ({ type: "spoilerBlock", attrs: { title: section.title ?? "" }, content: block(section.body) });

// 저장된 title·body·sections로 편집기 문서를 만듭니다. 마커 자리에는 해당 섹션을 블록으로 넣고,
// 마커보다 많은 섹션은 문서 끝에 붙입니다(보기 화면 layoutReview와 같은 규칙). 섹션보다 많은 마커는 버립니다.
export function reviewDoc(title: string, body: string, sections: SectionValue[] = []): JSONContent {
  const heading = title ? [{ type: "text", text: title.replace(/\s*\n\s*/g, " ") }] : [];
  const content: JSONContent[] = [];
  splitByMarkers(body ?? "").forEach((segment, i) => {
    if (i > 0 && i <= sections.length) content.push(spoilerNode(sections[i - 1]));
    if (segment.trim()) content.push(...parseBlocks(segment, "review"));
  });
  const used = Math.min(splitByMarkers(body ?? "").length - 1, sections.length);
  content.push(...sections.slice(used).map(spoilerNode));
  if (!content.some(n => n.type !== "spoilerBlock")) content.unshift({ type: "paragraph" });
  return { type: "doc", content: [{ type: "title", content: heading }, ...content] };
}

const plain = (node: JSONContent | undefined): string =>
  node?.text ?? (node?.content ?? []).map(plain).join("");

// 편집기 문서를 저장 값으로 나눕니다. 스포일러 블록 내용은 sections로만 가고 body에는 마커 한 줄만 남습니다.
export function splitReview(doc: JSONContent): ReviewValue {
  const [first, ...rest] = doc.content ?? [];
  const blocks = first?.type === "title" ? rest : doc.content ?? [];
  const pieces: string[] = [], sections: SectionValue[] = [];
  let run: JSONContent[] = [];
  const flush = () => {
    // 일반 글에서 정확한 마커 줄이 나오지 않게 한 번 더 막습니다(escapeText가 이미 [ ]를 이스케이프함).
    const text = escapeMarkerLines(serializeBlocks(run));
    if (text) pieces.push(text);
    run = [];
  };
  for (const node of blocks) {
    if (node.type !== "spoilerBlock") { run.push(node); continue; }
    flush();
    pieces.push(SPOILER_MARKER);
    sections.push({ title: String(node.attrs?.title ?? ""), body: sectionText({ type: "doc", content: node.content ?? [] }) });
  }
  flush();
  return { title: first?.type === "title" ? plain(first) : "", body: pieces.join("\n\n"), sections };
}

export const sectionDoc = (body: string): JSONContent => ({ type: "doc", content: block(body) });
// 섹션 내용은 섹션 서식(굵게·기울임·취소선·인용·목록)으로 낮춘 뒤 직렬화합니다.
// 인용·목록 안에서는 스키마상 소제목 등이 들어갈 수 있으므로 여기서 한 번 더 걸러 냅니다.
export const sectionText = (doc: JSONContent) => serializeBlocks(coerce(doc.content, "section"));
export const pageDoc = (body: string): JSONContent => ({ type: "doc", content: parseBlocks(body, "page") });
export const pageText = (doc: JSONContent) => serializeBlocks(coerce(doc.content, "page"));

