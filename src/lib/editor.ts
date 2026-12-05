// 브라우저 전용 편집기. editor-loader.ts의 loadEditor()로만 불러옵니다.
import { Editor } from "@tiptap/core";
import { UndoRedo } from "@tiptap/extensions";
import { schemaExtensions, reviewDoc, splitReview, sectionDoc, sectionText, type Mode } from "./editor-markdown.ts";
import type { Tool } from "./editor-loader.ts";

export interface EditorValue { title: string; body: string }
export interface EditorOptions {
  mode: Mode;
  title?: string;
  body: string;
  label: string;
  onChange: (value: EditorValue) => void;
  onState: () => void;
}

const activeName: Partial<Record<Tool, [string, Record<string, unknown>?]>> = {
  heading: ["heading", { level: 2 }], bold: ["bold"], italic: ["italic"], strike: ["strike"],
  quote: ["blockquote"], bullet: ["bulletList"], ordered: ["orderedList"],
};

export function mountEditor(element: HTMLElement, options: EditorOptions) {
  const { mode } = options;
  const inTitle = () => editor.state.selection.$from.parent.type.name === "title";
  const value = (): EditorValue => mode === "review"
    ? splitReview(editor.getJSON())
    : { title: "", body: sectionText(editor.getJSON()) };
  const editor: Editor = new Editor({
    element,
    extensions: [...schemaExtensions[mode], UndoRedo],
    content: mode === "review" ? reviewDoc(options.title ?? "", options.body) : sectionDoc(options.body),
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

  function command(tool: Tool, dry: boolean): boolean {
    try { return apply(tool, dry); } catch { return false; } // 이 모드 스키마에 없는 서식
  }
  function apply(tool: Tool, dry: boolean) {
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
