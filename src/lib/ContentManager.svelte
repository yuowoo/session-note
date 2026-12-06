<script lang="ts">
  import { createEventDispatcher, onMount } from "svelte";
  import { rpc, friendly } from "./api";
  import type { Card } from "./model";
  import ContentDetail from "./ContentDetail.svelte";
  import { kindLabels, kinds, type Kind } from "./content-kinds";
  type Row = { id: number; label: string; context: string; hidden: boolean };
  const dispatch = createEventDispatcher<{ scenario: Card; changed: void }>();
  let kind: Kind = "scenario", query = "", rows: Row[] = [], pages: (number | null)[] = [null], more = false;
  let selected = 0, loading = false, error = "", notice = "", version = 0;
  async function list(reset = true) {
    const seq = ++version; selected = 0; error = ""; loading = true;
    if (reset) pages = [null];
    try {
      const data = await rpc<Row[]>("admin_content_list", { kind_in: kind, query_in: query, before_id: pages[pages.length - 1] });
      if (seq === version) { rows = data.slice(0, 30); more = data.length > 30; }
    } catch (e) { if (seq === version) { rows = []; more = false; error = friendly(e); } }
    finally { if (seq === version) loading = false; }
  }
  /** Reloads the current page of the list, e.g. when the tab is shown again. */
  export function refresh() { notice = ""; return list(false); }
  const placeholders: Record<Kind, string> = {
    scenario: "시나리오 번호 또는 제목",
    review: "리뷰 번호, 제목 또는 내용",
    comment: "댓글 번호 또는 내용",
    message: "글 번호 또는 내용",
  };
  async function changed(message: string) {
    notice = message;
    await list(false);
    dispatch("changed");
  }
  onMount(() => { void list(); });
</script>
<section class="panel stack" id="content-manager">
  <h2>콘텐츠 관리</h2>
  <div class="segmented" role="group" aria-label="콘텐츠 종류">{#each kinds as k}<button type="button" aria-pressed={kind === k}
    on:click={() => { kind = k; query = ""; notice = ""; list(); }}>{kindLabels[k]}</button>{/each}</div>
  <form class="content-search" on:submit|preventDefault={() => list()}><input type="search" aria-label="콘텐츠 검색" placeholder={placeholders[kind]} bind:value={query}><button>검색</button></form>
  {#if notice}<p role="status" class="content-notice">{notice}</p>{/if}
  {#if loading}<p role="status">불러오는 중…</p>{:else}
    <div class="content-list">
    {#each rows as row (row.id)}<article class="content-row" class:open={selected === row.id}>
      <button class="manage-item" aria-expanded={selected === row.id} on:click={() => (selected = selected === row.id ? 0 : row.id)}>
        <span class="manage-line"><span class="manage-id">#{row.id}</span>{#if row.hidden}<span class="manage-hidden">숨김</span>{/if}<strong>{row.label || "(제목 없음)"}</strong></span>
        {#if kind !== "scenario" && row.context}<small class="manage-context">{row.context}</small>{/if}
        <span class="manage-chevron" aria-hidden="true">{selected === row.id ? "▴" : "▾"}</span></button>
      {#if selected === row.id}<div class="content-detail">{#key row.id}<ContentDetail {kind} id={row.id}
        on:scenario={e => dispatch("scenario", e.detail)} on:changed={e => changed(e.detail)} />{/key}</div>{/if}
    </article>{:else}<p class="muted">해당하는 콘텐츠가 없어요.</p>{/each}
    </div>
    {#if more || pages.length > 1}<div class="content-pages"><button disabled={pages.length === 1} on:click={() => { pages = pages.slice(0, -1); list(false); }}>이전</button>
      <button disabled={!more} on:click={() => { pages = [...pages, rows[rows.length - 1].id]; list(false); }}>다음</button></div>{/if}
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</section>
