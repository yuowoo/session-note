<script lang="ts">
  // Soft placeholder boxes shown while something loads, in place of a "loading…" line.
  export let lines = 3;
  export let title = false;
  export let media = false;
  export let compact = false;
  export let label = "불러오는 중";
  const widths = [100, 92, 76, 88, 64, 82];
</script>
<div class="skeleton" class:compact role="status" aria-label={label}>
  {#if media}<span class="sk sk-media"></span>{/if}
  <div class="sk-lines">
    {#if title}<span class="sk sk-title"></span>{/if}
    {#each Array(lines) as _, i}<span class="sk" style:width={widths[i % widths.length] + "%"}></span>{/each}
  </div>
</div>
