<script lang="ts">
  import { onMount, createEventDispatcher } from "svelte";
  import { rpc, friendly } from "./api";
  import type { Keyword } from "./model";

  export let shared = false;
  const dispatch = createEventDispatcher();
  type Tag = Pick<Keyword, "id" | "label" | "icon">;
  let items: Tag[] = [], selected: number | null = null;
  let label = "", icon = "🏷️", error = "", message = "", busy = false;
  function choose(id: number | null) {
    const tag = items.find(t => t.id === id);
    selected = id;
    label = tag?.label ?? "";
    icon = tag?.icon ?? "🏷️";
  }
  async function refresh() {
    items = await rpc<Tag[]>("managed_tags", { shared });
  }
  async function save(remove: boolean) {
    if (remove && !confirm("이 태그를 삭제할까요? 기존 리뷰에는 계속 표시됩니다.")) return;
    error = message = "";
    busy = true;
    try {
      if (remove) await rpc("delete_tag", { shared, k: selected });
      else await rpc("save_tag", { shared, k: selected, label_in: label, icon_in: icon });
      choose(null);
      await refresh();
      dispatch("changed");
      message = remove ? "태그를 삭제했어요." : "태그를 저장했어요.";
    } catch (e) { error = friendly(e); }
    finally { busy = false; }
  }
  onMount(() => { refresh().catch(e => error = friendly(e)); });
</script>
<section class="panel stack">
  <h2>{shared ? "기본 후기 태그" : "내 후기 태그"}</h2>
  <p>{shared ? "모든 사용자가 리뷰에 선택할 수 있어요." : "내 리뷰에 선택한 태그는 다른 사람도 볼 수 있어요."}</p>
  <form class="stack" on:submit|preventDefault={() => save(false)}>
    <label>편집할 태그<select disabled={busy} value={selected ?? ""} on:change={e => choose(Number(e.currentTarget.value) || null)}>
      <option value="">새 태그 추가</option>
      {#each items as t}<option value={t.id}>{t.icon} {t.label}</option>{/each}
    </select></label>
    <div class="formgrid">
      <label>태그 이름<input required maxlength="40" bind:value={label} /></label>
      <label>아이콘<input required maxlength="12" bind:value={icon} placeholder="예: 🎭" /></label>
    </div>
    <div class="actions"><button class="primary" disabled={busy}>태그 저장</button>
      {#if selected}<button type="button" disabled={busy} on:click={() => save(true)}>태그 삭제</button>{/if}
    </div>
  </form>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if message}<p role="status">{message}</p>{/if}
</section>
