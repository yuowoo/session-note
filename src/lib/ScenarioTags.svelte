<script lang="ts">
  import { structures } from "./scenario-search";
  export let tags: string[];
  export let limit: number | undefined = undefined;
  $: ordered = [
    ...tags.filter(t => t === "은닉 HO"),
    ...tags.filter(t => t !== "은닉 HO" && structures.includes(t)),
    ...tags.filter(t => !structures.includes(t)),
  ];
</script>

{#if ordered.length}
  <div class="minitags">
    {#each ordered.slice(0, limit) as tag}<small class:structure={structures.includes(tag)}>{tag}</small>{/each}
    {#if limit !== undefined && ordered.length > limit}<small title={ordered.slice(limit).join(", ")}>+{ordered.length - limit}</small>{/if}
  </div>
{/if}

<style>
  small { overflow-wrap: anywhere; }
  .minitags .structure { background: var(--accent-soft); color: var(--accent-strong); }
</style>
