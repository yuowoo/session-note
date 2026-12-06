import { before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { compile } from "svelte/compiler";
import { render } from "svelte/server";
import { parseMarkdown, charCount, draftProblem, decodeEntities, splitByMarkers, layoutReview, hasMarker, escapeMarkerLines, SPOILER_MARKER } from "../src/lib/markdown.ts";
import { reviewDoc, splitReview, sectionDoc, sectionText, escapeText, pageDoc, pageText } from "../src/lib/editor-markdown.ts";
import { reviewArgs } from "../src/lib/model.ts";

const B = "\\";
// --- 실제 렌더러(Markdown.svelte)를 서버 렌더링해 HTML을 검사합니다 ----------------------
let Markdown;
before(async () => {
  // node_modules 아래에 두어 svelte 패키지를 그대로 찾게 합니다.
  const dir = new URL("../node_modules/.cache/markdown-test/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const lib = new URL("../src/lib/", import.meta.url);
  for (const name of ["Markdown", "MarkdownNodes"]) {
    const source = await readFile(new URL(name + ".svelte", lib), "utf8");
    const { js } = compile(source, { generate: "server", filename: name + ".svelte" });
    const code = js.code
      .replaceAll('"./MarkdownNodes.svelte"', '"./MarkdownNodes.js"')
      .replaceAll('"./markdown"', JSON.stringify(new URL("markdown.ts", lib).href));
    await writeFile(new URL(name + ".js", dir), code);
  }
  Markdown = (await import(new URL("Markdown.js", dir).href)).default;
});
const html = (source, profile = "body") =>
  render(Markdown, { props: { source, profile } }).body.replace(/<!--[\[\]!\d]*-->/g, "");
const allowed = new Set(["div", "p", "h4", "blockquote", "ul", "ol", "li", "strong", "em", "del", "br", "hr"]);
function assertSafe(out) {
  for (const [, tag, attrs] of out.matchAll(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g)) {
    assert.ok(allowed.has(tag), `허용하지 않은 태그 ${tag}: ${out}`);
    const rest = attrs.replace(/\s*\/$/, "").replace(/^ class="md"$/, "").replace(/^ start="\d+"$/, "");
    assert.equal(rest, "", `허용하지 않은 속성 ${attrs}: ${out}`);
  }
}

test("HTML 주입 시도는 태그·속성 없이 글자로만 표시", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    '<a href="javascript:alert(1)">링크</a>',
    "[링크](javascript:alert(1))",
    "![이미지](https://example.com/x.png)",
    "<https://example.com>",
    "https://example.com",
    "<!-- 주석 --> 뒤",
    "> <iframe src=//evil></iframe>",
    "- <svg onload=alert(1)>",
    "**<b>굵게</b>**",
    "&lt;script&gt;alert(1)&lt;/script&gt;",
    "<style>body{display:none}</style>",
    "```\n<script>x</script>\n```",
    "    <script>들여쓰기</script>",
    "| a | b |\n|---|---|\n| <i>x</i> | y |",
    "[ref]: javascript:alert(1)\n\n[ref]",
  ];
  for (const attack of attacks) {
    const out = html(attack);
    assertSafe(out);
    assert.doesNotMatch(out, /<(script|img|a|iframe|svg|style|b|i|code|pre|table)\b/i, out);
    assertSafe(html(attack, "section"));
  }
  // 글자는 이스케이프되어 그대로 보입니다.
  assert.match(html("<script>alert(1)</script>"), /&lt;script>alert\(1\)&lt;\/script>/);
  assert.match(html("[링크](javascript:alert(1))"), /\[링크\]\(javascript:alert\(1\)\)/);
});

test("허용한 서식만 렌더링: 소제목·굵게·기울임·취소선·인용·목록·번호 목록·구분선", () => {
  const out = html("## 소제목\n\n**굵게** *기울임* ~~취소~~\n\n> 인용\n\n- 하나\n- 둘\n\n3. 셋\n4. 넷\n\n---\n\n끝");
  assertSafe(out);
  for (const tag of ["<h4>소제목</h4>", "<strong>굵게</strong>", "<em>기울임</em>", "<del>취소</del>", "<blockquote><p>인용</p></blockquote>",
    "<ul><li>하나</li><li>둘</li></ul>", '<ol start="3"><li>셋</li><li>넷</li></ol>', "<hr/>"])
    assert.ok(out.replace(/<hr\s*\/?>/g, "<hr/>").includes(tag), tag + " 없음: " + out);
  // 섹션 프로필: 소제목·번호 목록·구분선은 쓰지 않습니다.
  const section = html("## 소제목\n\n1. 하나\n\n---", "section");
  assert.doesNotMatch(section, /<h4|<ol|<hr/);
  assert.match(section, /<p>소제목<\/p>/);
});

test("기존 일반 텍스트 리뷰: 줄바꿈 유지, 링크·코드·HTML·밑줄 제목 미해석", () => {
  assert.equal(html("첫 줄\n둘째 줄\n\n새 문단"), '<div class="md"><p>첫 줄<br/>둘째 줄</p><p>새 문단</p></div>');
  const keep = ["HO_1_2 와 HO_3", "C:\\Users\\path", "a < b > c", "<3 좋아요", "#해시태그", "https://example.com/a_b",
    "    네 칸 들여쓰기", "`백틱`", "가격 3,000원 * 2"];
  for (const text of keep) {
    const nodes = parseMarkdown(text);
    assert.deepEqual(nodes, [{ t: "p", c: [{ t: "text", v: text }] }], text);
  }
  // 밑줄 제목(setext)은 끄므로 "텍스트\n---"는 제목이 아니라 문단 + 구분선입니다(배포 전 확인 쿼리 대상).
  assert.deepEqual(parseMarkdown("텍스트\n---").map(n => n.t), ["p", "hr"]);
  // 할 일 목록 표시는 글자로 남깁니다.
  assert.match(html("- [ ] 준비물"), /<li>\[ \] 준비물<\/li>/);
  // 엔티티는 편집기(Tiptap)와 같은 범위만 해석합니다.
  assert.equal(decodeEntities("&amp; &lt; &#44032; &nbsp;"), "& < 가 &nbsp;");
});

test("첫 줄 분리: 제목 노드와 본문, 여러 줄 제목 정리", () => {
  const doc = reviewDoc("후기 제목", "본문 첫 줄\n둘째 줄");
  assert.equal(doc.content[0].type, "title");
  assert.deepEqual(splitReview(doc), { title: "후기 제목", body: "본문 첫 줄  \n둘째 줄", sections: [] });
  // 서식이 있는 본문, 빈 본문
  const formatted = { type: "doc", content: [
    { type: "title", content: [{ type: "text", text: "제목" }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "장면" }] },
    { type: "paragraph", content: [{ type: "text", text: "굵게", marks: [{ type: "bold" }] }] },
  ] };
  assert.deepEqual(splitReview(formatted), { title: "제목", body: "## 장면\n\n**굵게**", sections: [] });
  assert.deepEqual(splitReview(reviewDoc("", "")), { title: "", body: "", sections: [] });
  // 제목은 한 줄로만 들어갑니다.
  assert.equal(splitReview(reviewDoc("둘로\n나뉜 제목", "본문")).title, "둘로 나뉜 제목");
});

test("사용자가 친 기호는 서식으로 바뀌지 않고 그대로 왕복", () => {
  const typed = ["*별표* 그대로", "1. 번호처럼", "2026) 날짜", "- 대시", "+ 플러스", "# 샵", "> 꺾쇠", "---", "===",
    "~~물결~~", "HO_1_2", "[[spoiler]]", "a < b <b>x</b>", B + "역슬래시" + B, "&amp; &lt;", "[x](javascript:1)", "`코드`"];
  for (const text of typed) {
    const body = splitReview({ type: "doc", content: [{ type: "title", content: [{ type: "text", text: "t" }] },
      { type: "paragraph", content: [{ type: "text", text }] }] }).body;
    assert.deepEqual(parseMarkdown(body), [{ t: "p", c: [{ t: "text", v: text }] }], `${text} → ${body}`);
    assert.deepEqual(splitReview(reviewDoc("t", body)).body, body, "다시 열어 저장해도 같음: " + text);
  }
  assert.equal(escapeText("1. a"), "1\\. a");
});

test("기존 일반 텍스트 리뷰를 편집기로 열어 저장해도 표시가 같음", () => {
  const legacy = ["줄1\n줄2\n\n새 문단", "1. 좋았던 점\n2. 아쉬운 점", "- 목록\n- 둘", "텍스트\n---\n아래", "<b>굵게</b> 그리고 &amp;",
    "HO_1_2 *강조* 끝", "> 인용\n본문"];
  for (const body of legacy) {
    const saved = splitReview(reviewDoc("제목", body)).body;
    assert.deepEqual(parseMarkdown(saved), parseMarkdown(body), `${JSON.stringify(body)} → ${JSON.stringify(saved)}`);
  }
});

test("부분 스포일러 편집기: 허용 서식만 남기고 왕복", () => {
  assert.equal(sectionText(sectionDoc("**굵게** *기울임* ~~취소~~\n\n> 인용\n\n- 목록")), "**굵게** *기울임* ~~취소~~\n\n> 인용\n\n- 목록");
  assert.equal(sectionText(sectionDoc("## 소제목\n\n1. 하나\n\n---")), "소제목\n\n- 하나\n\n\\---");
  assert.equal(sectionText(sectionDoc("")), "");
});

test("길이 제한: 코드포인트 기준, Postgres trim 규칙, 서식 기호 포함", () => {
  assert.equal(charCount("😀가"), 2);
  assert.equal(charCount("  가  "), 1);
  assert.equal(charCount("\n가\n"), 3);
  const ok = { title: "가".repeat(100), body: "나".repeat(5000), sections: [] };
  assert.equal(draftProblem(ok), "");
  // 제목이나 본문 중 하나만 있으면 됩니다.
  assert.equal(draftProblem({ ...ok, title: "" }), "");
  assert.equal(draftProblem({ ...ok, body: "\n\n" }), "");
  assert.match(draftProblem({ ...ok, title: "   ", body: "\n\n" }), /제목이나 본문 중 하나/);
  assert.match(draftProblem({ ...ok, title: "가".repeat(101) }), /100자 이하.*101자/);
  assert.match(draftProblem({ ...ok, body: "나".repeat(4996) + "**a**" }), /서식 기호를 포함해 5,000자.*5,001자/);
  assert.equal(draftProblem({ ...ok, title: "😀".repeat(100) }), "");
  assert.match(draftProblem({ ...ok, sections: [{ title: "", body: " " }] }), /스포일러 1 내용을 입력/);
  assert.match(draftProblem({ ...ok, sections: [{ title: "가".repeat(101), body: "x" }] }), /스포일러 1 제목/);
  assert.match(draftProblem({ ...ok, sections: Array.from({ length: 11 }, () => ({ title: "", body: "x" })) }), /10개까지/);
});

test("저장 인자: RPC 매개변수 이름과 순서 유지", () => {
  const args = reviewArgs({ sid: 1, rid: null, nick: "닉", role: "PL", title: "제목", body: "**본문**", hidden: false,
    points: { overall: 4 }, handout: null, sections: [{ title: "숨김", body: "내용" }], tags: [1] });
  assert.deepEqual(Object.keys(args), ["s", "r", "nick", "side", "heading", "content", "hidden", "points", "handout", "sections", "titles", "tags"]);
  assert.deepEqual([args.sections, args.titles], [["내용"], ["숨김"]]);
});

// --- 2단계: 인라인 스포일러 블록 -----------------------------------------------------
const titled = (title, ...blocks) => ({ type: "doc", content: [{ type: "title", content: [{ type: "text", text: title }] }, ...blocks] });
const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const spoiler = (title, ...blocks) => ({ type: "spoilerBlock", attrs: { title }, content: blocks });

test("스포일러 블록 저장: 내용은 sections·titles로, body에는 내용 없는 마커만", () => {
  const doc = titled("제목", para("공개 앞"), spoiler("HO1 비밀", para("범인은 집사")), para("공개 뒤"),
    spoiler("", { type: "blockquote", content: [para("두 번째 비밀")] }));
  const value = splitReview(doc);
  assert.equal(value.body, `공개 앞\n\n${SPOILER_MARKER}\n\n공개 뒤\n\n${SPOILER_MARKER}`);
  assert.deepEqual(value.sections, [{ title: "HO1 비밀", body: "범인은 집사" }, { title: "", body: "> 두 번째 비밀" }]);
  assert.doesNotMatch(value.body, /범인|두 번째 비밀/);
  const args = reviewArgs({ sid: 1, rid: null, nick: "n", role: "PL", ...value, hidden: false, points: {}, handout: null, tags: [] });
  assert.deepEqual(args.titles, ["HO1 비밀", ""]);
  assert.doesNotMatch(args.content, /범인|두 번째 비밀/);
  // 블록 안에 섞여 들어온 소제목·번호 목록·구분선·중첩 블록은 섹션 서식으로 낮춥니다.
  const messy = splitReview(titled("t", para("본문"), spoiler("", { type: "blockquote", content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "소제목" }] },
    { type: "orderedList", content: [{ type: "listItem", content: [para("하나")] }] },
    { type: "horizontalRule" }, spoiler("안쪽", para("중첩")),
  ] })));
  assert.equal(messy.sections[0].body, "> 소제목\n>\n> - 하나\n>\n> \\---\n>\n> 중첩");
});

test("사용자가 입력한 마커 글자는 마커가 되지 않음", () => {
  const value = splitReview(titled("t", para("[[spoiler]]"), para(" [[spoiler]] "), spoiler("", para("진짜"))));
  assert.equal(value.body.split("\n").filter(l => l === SPOILER_MARKER).length, 1);
  assert.equal(value.sections.length, 1);
  assert.deepEqual(layoutReview(value.body, 1).filter(p => p.kind === "spoiler").length, 1);
  assert.match(html(splitByMarkers(value.body)[0]), /\[\[spoiler\]\]/);
  // 정확한 마커 줄만 인정합니다.
  for (const notMarker of [" [[spoiler]]", "[[spoiler]] ", "> [[spoiler]]", "- [[spoiler]]", "[[SPOILER]]", "\\[\\[spoiler\\]\\]", "[[spoiler]] 뒤에 글"])
    assert.equal(hasMarker(notMarker), false, notMarker);
  assert.equal(hasMarker("a\r\n[[spoiler]]\r\nb"), true);
  assert.equal(escapeMarkerLines("a\n[[spoiler]]\nb"), "a\n\\[\\[spoiler\\]\\]\nb");
});

test("마커와 섹션 개수가 어긋날 때의 표시 규칙", () => {
  const shape = (body, n) => layoutReview(body, n).map(p => p.kind === "md" ? p.source.trim() : "S" + p.index).join("|");
  const m = SPOILER_MARKER;
  // 마커 없음(기존 리뷰): 본문 뒤에 모든 섹션
  assert.equal(shape("본문", 2), "본문|S0|S1");
  // 개수 일치: 제자리
  assert.equal(shape(`앞\n\n${m}\n\n중간\n\n${m}\n\n뒤`, 2), "앞|S0|중간|S1|뒤");
  // 마커가 더 많음: 남는 마커는 아무것도 그리지 않음(글자도 노출 안 함)
  assert.equal(shape(`앞\n\n${m}\n\n중간\n\n${m}\n\n${m}\n\n뒤`, 1), "앞|S0|중간|뒤");
  assert.equal(shape(`앞\n\n${m}`, 0), "앞");
  // 섹션이 더 많음: 남는 섹션은 끝에 순서대로
  assert.equal(shape(`앞\n\n${m}\n\n뒤`, 3), "앞|S0|뒤|S1|S2");
  // 섹션 원문은 레이아웃에 들어가지 않고 index만 있습니다(펼칠 때 open_review_section으로 조회).
  assert.ok(layoutReview(`a\n\n${m}`, 1).every(p => p.kind === "md" || Object.keys(p).sort().join() === "index,key,kind"));
});

test("편집기로 다시 열기: 마커 자리에 블록, 남는 섹션은 끝, 남는 마커는 버림", () => {
  const m = SPOILER_MARKER;
  const sections = [{ title: "하나", body: "**첫**" }, { title: "", body: "둘" }];
  const kinds = (doc) => doc.content.map(n => n.type === "spoilerBlock" ? "S:" + n.attrs.title : n.type).join(",");
  assert.equal(kinds(reviewDoc("t", `앞\n\n${m}\n\n뒤\n\n${m}`, sections)), "title,paragraph,S:하나,paragraph,S:");
  assert.equal(kinds(reviewDoc("t", "기존 본문", sections)), "title,paragraph,S:하나,S:");
  assert.equal(kinds(reviewDoc("t", `${m}\n\n${m}\n\n${m}\n\n끝`, sections.slice(0, 1))), "title,S:하나,paragraph");
  // 다시 저장하면 같은 값(기존 리뷰는 마커가 붙어 정리됨)
  assert.deepEqual(splitReview(reviewDoc("t", `앞\n\n${m}\n\n뒤\n\n${m}`, sections)),
    { title: "t", body: `앞\n\n${m}\n\n뒤\n\n${m}`, sections });
  assert.deepEqual(splitReview(reviewDoc("t", "기존 본문", sections)).body, `기존 본문\n\n${m}\n\n${m}`);
});

test("스포일러 블록만 있는 본문과 블록 상한", () => {
  const m = SPOILER_MARKER;
  const base = { title: "제목", sections: [{ title: "", body: "비밀" }] };
  assert.equal(draftProblem({ ...base, body: m }), "");
  assert.equal(draftProblem({ ...base, title: "", body: m }), "");
  assert.equal(draftProblem({ ...base, body: `공개\n\n${m}` }), "");
  assert.match(draftProblem({ ...base, body: `공개\n\n${m}`, sections: [{ title: "", body: "" }] }), /스포일러 1 내용/);
  const eleven = Array.from({ length: 11 }, () => ({ title: "", body: "x" }));
  assert.match(draftProblem({ title: "t", body: "공개", sections: eleven }), /스포일러 블록은 10개까지/);
});

test("마이페이지 미리보기는 공개 첫 줄만 표시하고 스포일러를 숨긴다", async () => {
  const {reviewPreview} = await import("../src/lib/markdown.ts");
  const review = {title:"", body:"[[spoiler]]\n\n**공개 첫 줄**\n둘째 줄",spoiler:false};
  assert.equal(reviewPreview(review),"공개 첫 줄");
  assert.equal(reviewPreview({...review,title:"제목"}),"제목");
  assert.equal(reviewPreview({...review,title:"숨긴 제목",spoiler:true}),"스포일러 리뷰");
});
test("사이트 안내 글 편집기: 기본 안내 글이 편집기를 거쳐도 그대로이고, 스포일러 블록은 풀림", async () => {
  const about = (await readFile("src/lib/about-default.md", "utf8")).replace(/\r/g, "").trimEnd();
  assert.equal(pageText(pageDoc(about)), about);
  const sample = "## 소제목\n\n1. 하나\n2. 둘\n\n---\n\n끝";
  assert.equal(pageText(pageDoc(sample)), sample);
  const doc = { type: "doc", content: [{ type: "spoilerBlock", attrs: { title: "" }, content: [{ type: "paragraph", content: [{ type: "text", text: "안쪽" }] }] }] };
  assert.equal(pageText(doc), "안쪽");
});
