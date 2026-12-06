<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { loadEditor, toolLabels, toolsFor } from "./editor-loader";
  import type { EditorHandle } from "./editor";
  import type { SectionDraft } from "./model";
  // review: 첫 줄이 제목인 리뷰 편집기, section: 부분 스포일러 내용 편집기
  // page: 관리자가 고치는 사이트 안내 글(소제목·목록·구분선, 제목 줄·스포일러 없음)
  export let mode: "review" | "section" | "page" = "review";
  export let title = "";
  export let body = "";
  // review 모드의 스포일러 블록들(제목·내용). 저장 시 sections·titles로 보냅니다.
  export let sections: SectionDraft[] = [];
  export let label: string;
  let host: HTMLDivElement, handle: EditorHandle | null = null;
  let loading = true, failed = false, version = 0, alive = true;
  async function start() {
    loading = true;
    failed = false;
    try {
      const { mountEditor } = await loadEditor();
      if (!alive) return;
      handle = mountEditor(host, {
        mode, title, body, sections, label,
        onChange: (value) => { title = value.title; body = value.body; if (mode === "review") sections = value.sections; },
        onState: () => version++,
      });
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
  }
  onMount(start);
  onDestroy(() => { alive = false; handle?.destroy(); });
</script>

<div class="rich-editor" class:section={mode === "section"}>
  <div class="rich-toolbar" role="toolbar" aria-label={label + " 서식"}>
    {#each toolsFor[mode] as tool (tool)}
      {@const _ = version}
      <!-- mousedown 기본 동작을 막아 편집 영역의 포커스와 한글 조합을 빼앗지 않습니다. -->
      <button type="button" class="tool-{tool}" title={toolLabels[tool][0]} aria-label={toolLabels[tool][0]}
        aria-pressed={tool === "rule" || tool === "spoiler" ? undefined : (_ >= 0 && !!handle?.active(tool))}
        disabled={!handle || !(_ >= 0 && handle.enabled(tool))}
        on:mousedown|preventDefault on:click={() => handle?.run(tool)}>{toolLabels[tool][1]}</button>
    {/each}
  </div>
  <div class="rich-host" bind:this={host}></div>
  {#if loading}<p class="muted" role="status">편집기를 불러오는 중…</p>{/if}
  {#if failed}<p role="alert">편집기를 불러오지 못했어요. <button type="button" on:click={start}>다시 시도</button></p>{/if}
</div>
