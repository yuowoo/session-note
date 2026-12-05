<script lang="ts">
  import { structures } from "./scenario-search";
  export let tags: string[];
  $: ordered = [
    ...tags.filter(t => t === "은닉 HO"),
    ...tags.filter(t => t !== "은닉 HO" && structures.includes(t)),
    ...tags.filter(t => !structures.includes(t)),
  ];
</script>

{#if ordered.length}
  <div class="minitags">
    {#each ordered as tag}<small class:structure={structures.includes(tag)}>{tag}</small>{/each}
  </div>
{/if}

<style>
  small { overflow-wrap: anywhere; }
  .minitags .structure { background: #f3e5e9; color: #674452; }
</style>
