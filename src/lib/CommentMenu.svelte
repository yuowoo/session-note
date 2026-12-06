<script lang="ts">
  import { createEventDispatcher } from "svelte";
  /** The "···" menu on a comment, styled like the review options menu. */
  export let items: { key: string; label: string; danger?: boolean }[];
  export let busy = false;
  const dispatch = createEventDispatcher<{ pick: string }>();
  let root: HTMLDivElement, trigger: HTMLButtonElement, open = false;
  function pick(key: string) { open = false; trigger.focus({ preventScroll: true }); dispatch("pick", key); }
</script>
<svelte:window on:keydown={e => { if (open && e.key === "Escape") { e.preventDefault(); open = false; trigger.focus({ preventScroll: true }); } }}
  on:pointerdown={e => { if (open && e.target instanceof Node && !root.contains(e.target)) open = false; }} />
{#if items.length}<div class="review-options comment-options" bind:this={root}
  on:focusout={e => { if (!root.contains(e.relatedTarget as Node | null)) open = false; }}>
  <button type="button" class="review-more" bind:this={trigger} aria-label="댓글 옵션" aria-expanded={open}
    on:click={() => (open = !open)}>···</button>
  {#if open}<div class="review-options-list">
    {#each items as item (item.key)}<button type="button" class:purge-button={item.danger} disabled={busy}
      on:click={() => pick(item.key)}>{item.label}</button>{/each}
  </div>{/if}
</div>{/if}
