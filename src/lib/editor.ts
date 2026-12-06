// 브라우저 전용 편집기. editor-loader.ts의 loadEditor()로만 불러옵니다.
import { Editor, type AnyExtension } from "@tiptap/core";
import { UndoRedo } from "@tiptap/extensions";
import {
  schemaExtensions, SpoilerBlock, reviewDoc, splitReview, sectionDoc, sectionText, pageDoc, pageText,
  type Mode, type ReviewValue, type SectionValue,
} from "./editor-markdown.ts";
import { toolsFor, type Tool } from "./editor-loader.ts";
import { SECTION_MAX, TITLE_MAX } from "./markdown.ts";

export type EditorValue = ReviewValue;
export interface EditorOptions {
  mode: Mode;
  title?: string;
  body: string;
  sections?: SectionValue[];
  label: string;
  onChange: (value: EditorValue) => void;
  onState: () => void;
}

const activeName: Partial<Record<Tool, [string, Record<string, unknown>?]>> = {
  heading: ["heading", { level: 2 }], bold: ["bold"], italic: ["italic"], strike: ["strike"],
  quote: ["blockquote"], bullet: ["bulletList"], ordered: ["orderedList"],
};
const sectionTools = new Set<Tool>(toolsFor.section);

// 스포일러 블록 화면: 머리(제목 입력칸·삭제 버튼, 편집 영역 밖)와 내용 영역.
// 제목 입력칸은 일반 <input>이며 ProseMirror가 그 안의 이벤트와 DOM 변경을 건드리지 않게 합니다(한글 조합 보호).
const SpoilerBlockView = SpoilerBlock.extend({
  addNodeView() {
    return ({ node: initial, getPos, editor }) => {
      let node = initial;
      const dom = document.createElement("div");
      dom.className = "spoiler-block";
      const head = document.createElement("div");
      head.className = "spoiler-head";
      head.contentEditable = "false";
      const label = document.createElement("label");
      label.textContent = "스포일러 블록 제목 (선택)";
      const input = document.createElement("input");
      input.maxLength = TITLE_MAX;
      input.placeholder = "예: HO3의 은닉 스포일러 · 접힌 상태에서도 보여요";
      input.value = node.attrs.title ?? "";
      label.append(input);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "블록 삭제";
      remove.setAttribute("aria-label", "스포일러 블록 삭제");
      head.append(label, remove);
      const content = document.createElement("div");
      content.className = "spoiler-content";
      dom.append(head, content);
      const at = () => { const pos = getPos(); return typeof pos === "number" ? pos : null; };
      input.addEventListener("input", () => {
        const pos = at();
        if (pos !== null) editor.view.dispatch(editor.view.state.tr.setNodeAttribute(pos, "title", input.value));
      });
      remove.addEventListener("click", () => {
        const pos = at();
        if (pos === null || !confirm("이 스포일러 블록과 내용을 지울까요?")) return;
        editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
      });
      return {
        dom,
        contentDOM: content,
        stopEvent: (event) => head.contains(event.target as globalThis.Node),
        ignoreMutation: (mutation) => head.contains(mutation.target),
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          // 입력 중인 칸은 건드리지 않습니다(조합 중인 글자 보호). 실행 취소 등으로 바뀐 경우만 반영합니다.
          if (document.activeElement !== input && input.value !== next.attrs.title) input.value = next.attrs.title ?? "";
          return true;
        },
      };
    };
  },
});

export function mountEditor(element: HTMLElement, options: EditorOptions) {
  const { mode } = options;
  const inTitle = () => editor.state.selection.$from.parent.type.name === "title";
  const inSpoiler = () => {
    const { $from } = editor.state.selection;
    for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === "spoilerBlock") return true;
    return false;
  };
  const spoilerCount = () => {
    let n = 0;
    editor.state.doc.forEach(child => { if (child.type.name === "spoilerBlock") n++; });
    return n;
  };
  const value = (): EditorValue => mode === "review"
    ? splitReview(editor.getJSON())
    : { title: "", body: (mode === "page" ? pageText : sectionText)(editor.getJSON()), sections: [] };
  const extensions: AnyExtension[] = schemaExtensions[mode].map(e => e.name === "spoilerBlock" ? SpoilerBlockView : e);
  const editor: Editor = new Editor({
    element,
    extensions: [...extensions, UndoRedo],
    content: mode === "review" ? reviewDoc(options.title ?? "", options.body, options.sections ?? [])
      : mode === "page" ? pageDoc(options.body) : sectionDoc(options.body),
    // 마크다운 단축 입력(**, - 등)은 한글 조합 중 오작동 위험이 있어 끕니다. 서식은 툴바와 단축키로만 넣습니다.
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": options.label, class: "rich-input" },
      // 제목 줄에는 서식 없이 글자만 붙여 넣습니다. 둘째 줄부터는 본문 문단으로 넣습니다.
      handlePaste(view, event) {
        if (!inTitle()) return false;
        const lines = (event.clipboardData?.getData("text/plain") ?? "").replace(/\r/g, "").split("\n");
        view.dispatch(view.state.tr.insertText(lines[0]));
        const rest = lines.slice(1).join("\n").trim();
        if (rest) {
          const after = editor.state.doc.firstChild!.nodeSize;
          editor.chain().insertContentAt(after, rest.split(/\n+/).map(text => ({ type: "paragraph", content: [{ type: "text", text }] }))).run();
        }
        return true;
      },
    },
    onUpdate: () => options.onChange(value()),
    onTransaction: () => options.onState(),
  });

  // 커서가 있는 최상위 블록 바로 뒤에 빈 스포일러 블록을 넣고 그 안으로 커서를 옮깁니다.
  function insertSpoiler(dry: boolean) {
    if (mode !== "review" || inSpoiler() || spoilerCount() >= SECTION_MAX) return false;
    if (dry) return true;
    const pos = editor.state.selection.$from.after(1);
    return editor.chain().focus()
      .insertContentAt(pos, { type: "spoilerBlock", attrs: { title: "" }, content: [{ type: "paragraph" }] })
      .setTextSelection(pos + 2).run();
  }
  function command(tool: Tool, dry: boolean): boolean {
    // 스포일러 블록 안에서는 섹션 서식(굵게·기울임·취소선·인용·목록)만 씁니다.
    if (inSpoiler() && !sectionTools.has(tool)) return false;
    try { return apply(tool, dry); } catch { return false; } // 이 모드 스키마에 없는 서식
  }
  function apply(tool: Tool, dry: boolean): boolean {
    if (tool === "spoiler") return insertSpoiler(dry);
    const chain = dry ? editor.can().chain() : editor.chain().focus();
    switch (tool) {
      case "heading": return chain.toggleHeading({ level: 2 }).run();
      case "bold": return chain.toggleBold().run();
      case "italic": return chain.toggleItalic().run();
      case "strike": return chain.toggleStrike().run();
      case "quote": return chain.toggleBlockquote().run();
      case "bullet": return chain.toggleBulletList().run();
      case "ordered": return chain.toggleOrderedList().run();
      case "rule": return chain.setHorizontalRule().run();
    }
  }

  return {
    run(tool: Tool) { if (!inTitle()) command(tool, false); },
    enabled: (tool: Tool) => editor.isEditable && !inTitle() && command(tool, true),
    active(tool: Tool) {
      const name = activeName[tool];
      return !!name && editor.isActive(name[0], name[1]);
    },
    focus: () => editor.commands.focus(),
    destroy: () => editor.destroy(),
  };
}
export type EditorHandle = ReturnType<typeof mountEditor>;
