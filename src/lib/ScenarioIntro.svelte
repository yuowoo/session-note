<script lang="ts">
  export let intro: string;
  let expanded = false;
  let height = 0;
  let content: HTMLParagraphElement;
  $: limit = content && height ? 3 * parseFloat(getComputedStyle(content).lineHeight) : 0;
  $: overflows = limit > 0 && height > limit + 1;
</script>

<div class="overview">
  <h2>공개 개요</h2>
  <div id="scenario-overview" class="excerpt" class:collapsed={!expanded} class:fade={overflows && !expanded}>
    <p bind:this={content} bind:offsetHeight={height}>{intro}</p>
  </div>
  {#if overflows}
    <button type="button" aria-controls="scenario-overview" aria-expanded={expanded}
      on:click={() => expanded = !expanded}>{expanded ? "접기" : "전체 보기"} <span aria-hidden="true">⌄</span></button>
  {/if}
</div>

<style>
  .excerpt { margin-top: .45rem; font-size: .95rem; line-height: 1.65; }
  .excerpt.collapsed { max-height: 4.95em; overflow: hidden; }
  .fade { mask-image: linear-gradient(to bottom, black 56%, transparent); }
  .excerpt p { margin: 0; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
  .overview button { display: flex; align-items: center; justify-content: center; gap: .4rem; margin: .25rem auto 0; border: 0; background: transparent; color: var(--muted); }
  button[aria-expanded="true"] span { transform: rotate(180deg); }
</style>
