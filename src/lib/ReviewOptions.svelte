<script lang="ts">
  import { createEventDispatcher } from "svelte";
  export let busy: boolean;
  export let guest: boolean;
  export let sid: number;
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
  role="group" aria-label="내 리뷰 관리">
  <button type="button" class="review-more" bind:this={trigger}
    aria-label="리뷰 관리 옵션" aria-expanded={open} on:click={() => open = !open}>···</button>
  {#if open}<div class="review-options-list">
    <button type="button" disabled={busy} on:click={() => { close(); dispatch("edit"); }}>수정</button>
    <button type="button" disabled={busy} on:click={() => { close(); dispatch("remove"); }}>삭제</button>
    {#if guest}<a href={"#/login?to="+sid}>이메일 재인증</a>{/if}
  </div>{/if}
</div>
