<script lang="ts">
  import { createEventDispatcher } from "svelte";
  export let busy: boolean;
  export let guest = false;
  const dispatch = createEventDispatcher<{edit: void; remove: void}>();
  let root: HTMLDivElement, trigger: HTMLButtonElement;
  let open = false;
  function close() {
    open = false;
    trigger.focus({preventScroll: true});
  }
</script>
<svelte:window on:keydown={e => { if (open && e.key === "Escape") { e.preventDefault(); close(); } }}
  on:pointerdown={e => {
  if (open && e.target instanceof Node && !root.contains(e.target)) open = false;
}} />
<div class="review-options" bind:this={root}
  on:focusout={e => { if (!root.contains(e.relatedTarget as Node | null)) open = false; }}
  role="group" aria-label={guest ? "비회원 리뷰 관리" : "내 리뷰 관리"}>
  <button type="button" class="review-more" bind:this={trigger}
    aria-label="리뷰 관리 옵션" aria-expanded={open} on:click={() => open = !open}>···</button>
  {#if open}<div class="review-options-list">
    <button type="button" disabled={busy} on:click={() => { close(); dispatch("edit"); }}>{guest ? "비밀번호로 수정" : "수정"}</button>
    <button type="button" disabled={busy} on:click={() => { close(); dispatch("remove"); }}>{guest ? "비밀번호로 삭제" : "삭제"}</button>
  </div>{/if}
</div>
