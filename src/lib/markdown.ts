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
  if (blank(title)) return "첫 줄에 후기 제목을 입력해 주세요.";
  if (charCount(title) > TITLE_MAX) return `제목(첫 줄)은 ${TITLE_MAX}자 이하로 입력해 주세요. 지금 ${n(charCount(title))}자예요.`;
  if (blank(body)) return "제목 아래 줄부터 후기 본문을 입력해 주세요.";
  if (charCount(body) > BODY_MAX) return `본문은 서식 기호를 포함해 ${n(BODY_MAX)}자 이하로 입력해 주세요. 지금 ${n(charCount(body))}자예요.`;
  if (sections.length > SECTION_MAX) return `부분 스포일러는 ${SECTION_MAX}개까지 넣을 수 있어요.`;
  for (const [i, s] of sections.entries()) {
    if (charCount(s.title) > TITLE_MAX) return `스포일러 ${i + 1} 제목은 ${TITLE_MAX}자 이하로 입력해 주세요.`;
    if (blank(s.body)) return `스포일러 ${i + 1} 내용을 입력해 주세요.`;
    if (charCount(s.body) > BODY_MAX) return `스포일러 ${i + 1} 내용은 서식 기호를 포함해 ${n(BODY_MAX)}자 이하로 입력해 주세요.`;
  }
  return "";
}
