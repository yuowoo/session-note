<script lang="ts">
  import Stars from "./Stars.svelte";
  export let rule = "";
  export let score: number | null;
  export let voters: number;
  export let onCover = false;
</script>

<div class="badges" class:on-cover={onCover}>
  {#if rule}<span class="badge rule">{rule}</span>{/if}
  <span class="badge" title="전체 만족도"><span class="sr-only">전체 만족도 </span><Stars {score} aggregate/>{voters}명</span>
</div>

<style>
  .badges { display: flex; align-items: flex-start; flex-wrap: wrap; gap: .35rem; }
  .on-cover { position: absolute; inset: .65rem .75rem auto; justify-content: flex-end; }
  .badge {
    display: inline-flex; align-items: center; gap: .3rem; max-width: 100%;
    padding: .2rem .45rem; border: 1px solid #ffffff80; border-radius: 4px;
    background: #fcfaf0ed; color: #354137; font-size: .76rem; font-weight: 700;
  }
  .rule { overflow-wrap: anywhere; }
  .badge :global(small) { font: inherit; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
