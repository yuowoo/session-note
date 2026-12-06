<script lang="ts">
  import Stars from "./Stars.svelte";
  export let rule: string;
  export let score: number | null = null;
  export let voters = 0;
  export let onCover = false;
</script>

<div class="badges" class:on-cover={onCover}>
  {#if rule}<span class="badge rule">{rule}</span>{/if}
  {#if onCover}<span class="badge rating-badge" title="전체 만족도"><span class="sr-only">전체 만족도 </span><Stars {score} aggregate/>{voters}명</span>{/if}
</div>

<style>
  .badges { display: flex; align-items: flex-start; flex-wrap: wrap; gap: .35rem; }
  .on-cover { position: absolute; inset: .65rem .75rem auto; display: grid; grid-template-columns: minmax(0, 1fr) auto; }
  .badge {
    display: inline-flex; align-items: center; gap: .3rem; max-width: 100%;
    padding: .2rem .45rem; border: 1px solid #ffffff80; border-radius: 4px;
    background: #fcfaf0ed; color: #354137; font-size: .76rem; font-weight: 700;
  }
  .rule { justify-self: start; min-width: 0; overflow-wrap: anywhere; }
  /* Off the cover (detail page) the rule reads like the site's section kickers instead of a sticker. */
  .badges:not(.on-cover) .rule {
    padding: 0; border: 0; border-radius: 0; background: none;
    color: var(--accent); font-size: .78rem; font-weight: 800; letter-spacing: .12em;
  }
  .rating-badge { grid-column: 2; white-space: nowrap; }
  .badge :global(small) { font: inherit; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
