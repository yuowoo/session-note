<script lang="ts">
  import Cover from "./Cover.svelte";
  import ScenarioBadges from "./ScenarioBadges.svelte";
  import ScenarioMeta from "./ScenarioMeta.svelte";
  import ScenarioTags from "./ScenarioTags.svelte";
  import type { Card } from "./model";
  // The browse-grid card, shared by the main page and My Page likes.
  export let card: Card;
</script>
<a class="card" href={"#/scenario/" + card.id}
  ><div class="thumb">
    <Cover {card} />
    <ScenarioBadges rule={card.system_name} score={card.rating}
      voters={card.rating_count ?? (card.rating == null ? 0 : card.review_count)} onCover/>
  </div>
  <div class="cardbody">
    <div class="card-titles">
      <h3>{card.title}</h3>
      {#if card.translation?.trim()}<span>{card.translation}</span>{/if}
    </div>
    {#if card.catchphrase?.trim()}<p class="card-catchphrase">{card.catchphrase}</p>{/if}
    <ScenarioMeta {card}/>
    {#if card.tags.length}<div class="cardfoot"><ScenarioTags tags={card.tags} limit={3}/></div>{/if}
  </div></a
>
