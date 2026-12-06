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
  <form class="actions" on:submit|preventDefault={() => list()}><input aria-label="콘텐츠 검색" placeholder="번호 또는 키워드" bind:value={query}><button>검색</button></form>
  {#if notice}<p role="status">{notice}</p>{/if}
  {#if loading}<p role="status">불러오는 중…</p>{:else}
    {#each rows as row (row.id)}<article class="moderation-record">
      <button class="manage-item" aria-expanded={selected === row.id} on:click={() => (selected = selected === row.id ? 0 : row.id)}>
        <small>#{row.id}{row.hidden ? " · 소프트 삭제됨" : ""}{kind !== "scenario" ? " · " + row.context : ""}</small>
        <strong>{row.label}</strong></button>
      {#if selected === row.id}{#key row.id}<ContentDetail {kind} id={row.id}
        on:scenario={e => dispatch("scenario", e.detail)} on:changed={e => changed(e.detail)} />{/key}{/if}
    </article>{:else}<p>해당하는 콘텐츠가 없습니다.</p>{/each}
    {#if more || pages.length > 1}<div class="actions"><button disabled={pages.length === 1} on:click={() => { pages = pages.slice(0, -1); list(false); }}>이전</button>
      <button disabled={!more} on:click={() => { pages = [...pages, rows[rows.length - 1].id]; list(false); }}>다음</button></div>{/if}
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</section>
