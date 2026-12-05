<script lang="ts">
  import { coverSource } from "./cover";
  import type { Card } from "./model";
  export let card: Card;
  export let preview = "";
  export let alt = "";
  $: source = preview ? Promise.resolve(preview) : coverSource(card);
</script>
{#await source}
  <img {alt} src={"/art/" + card.art + ".webp"} />
{:then url}
  <img {alt} src={url} />
{/await}
