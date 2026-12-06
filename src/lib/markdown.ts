// 리뷰 본문 마크다운의 공용 규칙입니다. 보기 화면 렌더러와 편집기(editor-markdown.ts)가 같은 파서 설정을 씁니다.
// 원시 HTML, 링크, 이미지, 코드, 표, 밑줄 제목(setext)은 문법으로 인식하지 않고 글자 그대로 둡니다.
import { Marked, type MarkedExtension, type Token } from "marked";

const off = () => undefined;
export const markedOptions: MarkedExtension = {
  gfm: true,
  breaks: true,
  tokenizer: {
    html: off, tag: off, lheading: off, code: off, fences: off, codespan: off,
    link: off, reflink: off, autolink: off, url: off, def: off, table: off,
  },
};
export const createMarked = () => new Marked(markedOptions);
const marked = createMarked();

// 허용 목록. 렌더러(MarkdownNodes.svelte)는 이 노드만 고정된 태그로 그리고, 글자는 항상 텍스트로 넣습니다.
export type MdNode =
  | { t: "text"; v: string }
  | { t: "br" }
  | { t: "hr" }
  | { t: "p" | "h" | "quote" | "ul" | "li" | "strong" | "em" | "del"; c: MdNode[] }
  | { t: "ol"; c: MdNode[]; start: number };
// body: 리뷰 본문 전체 서식. section: 부분 스포일러(소제목·번호 목록·구분선 없음).
export type Profile = "body" | "section";

// Tiptap 마크다운 파서(@tiptap/core decodeHtmlEntities)와 같은 범위만 해석합니다.
const named: Record<string, string> = { lt: "<", gt: ">", quot: '"', amp: "&" };
function codePoint(n: number) {
  return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : "�";
}
export function decodeEntities(text: string) {
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(lt|gt|quot|amp));/g,
    (_, dec, hex, name) => dec !== undefined ? codePoint(Number(dec))
      : hex !== undefined ? codePoint(parseInt(hex, 16)) : named[name]);
}

const text = (v: string): MdNode => ({ t: "text", v });
const raw = (token: Token) => text((token as { raw?: string }).raw ?? "");

// 이웃한 글자 노드를 하나로 합칩니다(escape 토큰 등으로 나뉜 글자).
function merge(nodes: MdNode[]): MdNode[] {
  const out: MdNode[] = [];
  for (const node of nodes) {
    const last = out[out.length - 1];
    if (node.t === "text" && last?.t === "text") out[out.length - 1] = text(last.v + node.v);
    else if (node.t !== "text" || node.v) out.push(node);
  }
  return out;
}
function inline(tokens: Token[] | undefined): MdNode[] {
  return merge((tokens ?? []).flatMap((token): MdNode | MdNode[] => {
    switch (token.type) {
      // 중첩된 text 토큰은 감싸는 태그 없이 펼칩니다.
      case "text": return token.tokens?.length ? inline(token.tokens) : text(decodeEntities(token.text));
      case "escape": return text(token.text);
      case "strong": return { t: "strong", c: inline(token.tokens) };
      case "em": return { t: "em", c: inline(token.tokens) };
      case "del": return { t: "del", c: inline(token.tokens) };
      case "br": return { t: "br" };
      default: return raw(token);
    }
  }));
}

function blocks(tokens: Token[] | undefined, profile: Profile): MdNode[] {
  const out: MdNode[] = [];
  for (const token of tokens ?? []) {
    switch (token.type) {
      case "space": break;
      case "paragraph": out.push({ t: "p", c: inline(token.tokens) }); break;
      case "text": out.push(...(token.tokens?.length ? inline(token.tokens) : [text(decodeEntities(token.text))])); break;
      case "heading": out.push({ t: profile === "body" ? "h" : "p", c: inline(token.tokens) }); break;
      case "hr": out.push(profile === "body" ? { t: "hr" } : { t: "p", c: [text(token.raw.trim())] }); break;
      case "blockquote": out.push({ t: "quote", c: blocks(token.tokens, profile) }); break;
      case "list": {
        const items: MdNode[] = token.items.map((item: Token & { tokens?: Token[] }) => ({ t: "li" as const, c: blocks(item.tokens, profile) }));
        const start = typeof token.start === "number" ? token.start : 1;
        out.push(token.ordered && profile === "body" ? { t: "ol", c: items, start } : { t: "ul", c: items });
        break;
      }
      // gfm 할 일 목록 표시는 서식으로 쓰지 않고 원래 글자로 보여 줍니다.
      case "checkbox": out.push(text(token.checked ? "[x] " : "[ ] ")); break;
      default: out.push(raw(token));
    }
  }
  return out;
}

export function parseMarkdown(source: string | null | undefined, profile: Profile = "body"): MdNode[] {
  return blocks(marked.lexer(source ?? ""), profile);
}

// --- 길이 규칙 -------------------------------------------------------------
// DB는 length(trim(x))로 검사합니다. Postgres trim()은 공백(U+0020)만 지우고, length()는 코드포인트 수입니다.
export const TITLE_MAX = 100, BODY_MAX = 5000, SECTION_MAX = 10;
export const pgTrim = (s: string) => s.replace(/^ +| +$/g, "");
export const charCount = (s: string) => [...pgTrim(s)].length;
const blank = (s: string) => !s.trim();
const n = (v: number) => v.toLocaleString("ko-KR");

export interface Draft { title: string; body: string; sections: { title: string; body: string }[] }
// 저장 전에 보여 줄 첫 번째 문제. 없으면 빈 문자열입니다.
export function draftProblem({ title, body, sections }: Draft): string {
  // 제목과 본문 중 하나만 있어도 됩니다. 스포일러 블록도 본문으로 칩니다.
  if (blank(title) && blank(body)) return "후기 제목이나 본문 중 하나는 입력해 주세요.";
  if (charCount(title) > TITLE_MAX) return `제목(첫 줄)은 ${TITLE_MAX}자 이하로 입력해 주세요. 지금 ${n(charCount(title))}자예요.`;
  if (charCount(body) > BODY_MAX) return `본문은 서식 기호를 포함해 ${n(BODY_MAX)}자 이하로 입력해 주세요. 지금 ${n(charCount(body))}자예요.`;
  if (sections.length > SECTION_MAX) return `스포일러 블록은 ${SECTION_MAX}개까지 넣을 수 있어요.`;
  for (const [i, s] of sections.entries()) {
    if (charCount(s.title) > TITLE_MAX) return `스포일러 ${i + 1} 제목은 ${TITLE_MAX}자 이하로 입력해 주세요.`;
    if (blank(s.body)) return `스포일러 ${i + 1} 내용을 입력해 주세요.`;
    if (charCount(s.body) > BODY_MAX) return `스포일러 ${i + 1} 내용은 서식 기호를 포함해 ${n(BODY_MAX)}자 이하로 입력해 주세요.`;
  }
  return "";
}

// --- 인라인 스포일러 블록 ------------------------------------------------------
// body에는 스포일러 내용 대신 이 줄만 남깁니다. n번째 마커 자리에 n번째 섹션(position n)을 보여 줍니다.
// 마커는 앞뒤 공백 없이 한 줄 전체가 정확히 이 문자열일 때만 인정합니다(인용·목록 안, 앞뒤 공백, 대소문자 변형은 글자).
// 편집기는 사용자가 친 [ ]를 \[ \]로 이스케이프하므로 사용자가 편집기에서 마커를 만들 수 없습니다.
export const SPOILER_MARKER = "[[spoiler]]";
const markerLine = /^\[\[spoiler\]\]$/;
const lines = (body: string) => body.replace(/\r\n?/g, "\n").split("\n");
export const hasMarker = (body: string) => lines(body).some(l => markerLine.test(l));
// 마커 줄을 기준으로 본문을 나눕니다. 조각 수 = 마커 수 + 1.
export function splitByMarkers(body: string): string[] {
  const parts: string[][] = [[]];
  for (const line of lines(body)) {
    if (markerLine.test(line)) parts.push([]);
    else parts[parts.length - 1].push(line);
  }
  return parts.map(p => p.join("\n"));
}
export const withoutMarkers = (body: string) => splitByMarkers(body).join("\n");
// 마커 자리가 아닌 곳에 생긴 정확한 마커 줄을 글자로 바꿉니다(방어용).
export const escapeMarkerLines = (markdown: string) =>
  lines(markdown).map(l => markerLine.test(l) ? "\\[\\[spoiler\\]\\]" : l).join("\n");

export type ReviewPart = { kind: "md"; source: string; key: string } | { kind: "spoiler"; index: number; key: string };
// 표시 규칙
// - 마커가 없으면(기존 리뷰·예전 화면에서 저장한 글) 본문 뒤에 섹션을 모두 순서대로 붙입니다.
// - i번째 마커는 i번째 섹션 자리입니다. 섹션보다 많은 마커는 아무것도 그리지 않습니다(마커 글자는 노출하지 않음).
// - 마커보다 많은 섹션은 본문 끝에 순서대로 붙입니다. 어떤 경우에도 섹션은 빠지지 않습니다.
export function layoutReview(body: string, sectionCount: number): ReviewPart[] {
  const parts: ReviewPart[] = [];
  let next = 0;
  splitByMarkers(body).forEach((source, i) => {
    if (i > 0 && next < sectionCount) { parts.push({ kind: "spoiler", index: next, key: "s" + next }); next++; }
    if (source.trim()) parts.push({ kind: "md", source, key: "m" + i });
  });
  for (; next < sectionCount; next++) parts.push({ kind: "spoiler", index: next, key: "s" + next });
  return parts;
}


export function reviewPreview(review: { spoiler: boolean; title: string | null; body: string | null }) {
  if (review.spoiler) return "스포일러 리뷰";
  if (review.title?.trim()) return review.title.trim();
  const textOf = (node: MdNode): string => node.t === "text" ? node.v : "c" in node ? node.c.map(textOf).join("") : "";
  for (const line of withoutMarkers(review.body ?? "").split("\n")) {
    const text = parseMarkdown(line).map(textOf).join("").trim();
    if (text) return text;
  }
  return "리뷰 보기";
}
