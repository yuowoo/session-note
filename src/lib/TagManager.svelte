<script lang="ts">
  import { onMount, createEventDispatcher } from "svelte";
  import { rpc, friendly } from "./api";
  import type { Keyword } from "./model";

  import { menuLabel, orderedMenus } from "./tag-menus";

  /** shared: the admin editor for base keywords. Otherwise the member's own keywords as chips. */
  export let shared = false;
  const dispatch = createEventDispatcher();
  type Tag = Pick<Keyword, "id" | "label" | "icon"> & { kind?: string; uses?: number };
  let menus: string[] = [], menu = "중립", newMenu = "";
  let items: Tag[] = [], selected: number | null = null;
  let label = "", icon = "🏷️", error = "", message = "", busy = false;
  // Personal chips: which one is being renamed, and the add box at the end.
  let editing: number | null = null, adding = false, newLabel = "", newIcon = "";
  function choose(id: number | null) {
    const tag = items.find(t => t.id === id);
    selected = id;
    menu = tag?.kind ?? "중립"; newMenu = "";
    label = tag?.label ?? "";
    icon = tag?.icon ?? "🏷️";
  }
  async function refresh() {
    if (shared) {
      const editor = await rpc<{ menus: string[]; tags: Tag[] }>("shared_tag_editor");
      menus = orderedMenus(editor.menus);
      items = editor.tags;
      return;
    }
    items = await rpc<Tag[]>("managed_tags", { shared });
  }
  async function save(remove: boolean) {
    error = message = "";
    busy = true;
    try {
      if (shared && remove) {
        await refresh();
        const tag = items.find(t => t.id === selected);
        if (!tag) throw Error("이미 삭제된 키워드예요.");
        if (!confirm(`‘${tag.label}’ 키워드를 삭제하면 리뷰 ${tag.uses}건에서 이 키워드가 제거돼요. 삭제할까요?`)) return;
        await rpc("remove_shared_tag", { k: selected, expected_uses: tag.uses });
      } else if (shared) {
        await rpc("save_shared_tag", { k: selected, label_in: label, icon_in: icon,
          menu: menu || newMenu.trim(), create_menu: !menu });
      } else if (remove && !confirm("이 키워드를 삭제할까요? 이미 쓴 리뷰에는 계속 표시돼요.")) return;
      else if (remove) await rpc("delete_tag", { shared, k: selected });
      else await rpc("save_tag", { shared, k: selected, label_in: label, icon_in: icon });
      choose(null);
      editing = null;
      await refresh();
      dispatch("changed");
      message = remove ? "키워드를 삭제했어요." : "키워드를 저장했어요.";
    } catch (e) { error = friendly(e); }
    finally { busy = false; }
  }
  function startEdit(t: Tag) { choose(t.id); editing = t.id; adding = false; error = message = ""; }
  function startRemove(t: Tag) { choose(t.id); void save(true); }
  async function add() {
    if (!newLabel.trim() || busy) return;
    choose(null);
    label = newLabel.trim(); icon = newIcon.trim() || "🏷️";
    await save(false);
    if (!error) { newLabel = ""; newIcon = ""; adding = false; }
  }
  onMount(() => { refresh().catch(e => error = friendly(e)); });
</script>
{#if shared}
<section class="panel stack">
  <h2>기본 키워드</h2>
  <p>모든 사용자가 리뷰에 고를 수 있어요. 칩을 누르면 수정할 수 있어요.</p>
  <div class="keyword-board">
    {#each menus as kind}{@const group = items.filter(t => (t.kind ?? "중립") === kind)}
      {#if group.length}<div class="keyword-row"><span class="keyword-kind">{menuLabel(kind)}</span>
        <div class="pills">{#each group as t (t.id)}<button type="button" class="keyword-chip" aria-pressed={selected === t.id}
          on:click={() => choose(selected === t.id ? null : t.id)}>{t.icon} {t.label}{#if t.uses != null}<small>{t.uses}</small>{/if}</button>{/each}</div>
      </div>{/if}
    {/each}
  </div>
  <form class="stack keyword-editor" on:submit|preventDefault={() => save(false)}>
    <div class="keyword-editor-head">
      <strong>{selected ? "키워드 수정" : "새 키워드 추가"}</strong>
      {#if selected}<button type="button" class="textbutton" on:click={() => choose(null)}>새로 추가하기</button>{/if}
    </div>
    <label>키워드 메뉴<select bind:value={menu} disabled={busy}>
      {#each menus as kind}<option value={kind}>{menuLabel(kind)}</option>{/each}
      <option value="">+ 새 메뉴</option>
    </select></label>
    {#if !menu}<label>새 메뉴 이름<input required maxlength="40" bind:value={newMenu} /></label>{/if}
    <div class="formgrid">
      <label>키워드 이름<input required maxlength="40" bind:value={label} /></label>
      <label>아이콘<input required maxlength="12" bind:value={icon} placeholder="예: 🎭" /></label>
    </div>
    <div class="actions"><button class="primary pill" disabled={busy}>키워드 저장</button>
      {#if selected}<button type="button" disabled={busy} on:click={() => save(true)}>키워드 삭제</button>{/if}
      {#if error}<span role="alert">{error}</span>{:else if message}<span role="status">{message}</span>{/if}
    </div>
  </form>
</section>
{:else}
<section class="panel stack">
  <p class="muted">나만 리뷰에 쓸 수 있고, 키워드 통계에는 나타나지 않아요.</p>
  <div class="pills my-keywords">
    {#each items as t (t.id)}<span class="keyword-chip mine" class:active={editing === t.id}>{t.icon} {t.label}
      <button type="button" class="chip-tool" aria-label={t.label + " 수정"} disabled={busy} on:click={() => startEdit(t)}>✎</button>
      <button type="button" class="chip-tool" aria-label={t.label + " 삭제"} disabled={busy} on:click={() => startRemove(t)}>×</button>
    </span>{/each}
    {#if adding}<span class="keyword-add">
        <input class="keyword-icon" aria-label="키워드 아이콘 (선택)" maxlength="12" placeholder="🏷️" bind:value={newIcon} />
        <input aria-label="새 키워드" maxlength="40" placeholder="예: BGM이 좋아요" bind:value={newLabel}
          on:keydown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } else if (e.key === "Escape") adding = false; }} />
        <button type="button" class="primary" disabled={busy || !newLabel.trim()} on:click={add}>추가</button>
        <button type="button" class="textbutton" on:click={() => (adding = false)}>취소</button>
      </span>
    {:else}<button type="button" class="keyword-add-open" on:click={() => { adding = true; editing = null; }}>+ 키워드 추가</button>{/if}
  </div>
  {#if !items.length && !adding}<p class="muted">아직 만든 키워드가 없어요. 리뷰를 쓸 때나 여기서 추가할 수 있어요.</p>{/if}
  {#if editing}<form class="keyword-edit" on:submit|preventDefault={() => save(false)}>
    <div class="formgrid">
      <label>키워드 이름<input required maxlength="40" bind:value={label} /></label>
      <label>아이콘<input required maxlength="12" bind:value={icon} /></label>
    </div>
    <div class="actions"><button class="primary pill" disabled={busy}>저장</button>
      <button type="button" disabled={busy} on:click={() => { editing = null; choose(null); }}>취소</button></div>
  </form>{/if}
  {#if error}<p role="alert">{error}</p>{:else if message}<p role="status">{message}</p>{/if}
</section>
{/if}
