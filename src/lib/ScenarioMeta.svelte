<script lang="ts">
  import Stars from "./Stars.svelte";
  import Icon from "./Icon.svelte";
  import type { Card } from "./model";
  import { partyLabel, timeLabel } from "./scenario-search";

  export let card: Card;
  export let detailed = false;
  $: voice = detailed && timeLabel(card.voice_min, card.voice_max);
  $: text = detailed && timeLabel(card.text_min, card.text_max);
</script>

<div class="meta scenario-meta">
  {#if !detailed || card.writer?.trim() || card.players > 0}
    <div class="byline" class:stacked={detailed}>
      {#if card.writer?.trim()}<span><Icon name="pen" size={15}/>라이터 · {card.writer}</span>{/if}
      {#if card.players > 0}<span><Icon name="users" size={15}/>{partyLabel(card)}</span>{/if}
      {#if !detailed}<span aria-label={"시나리오 좋아요 " + (card.scenario_likes ?? 0) + "개"}><Icon name="heart" size={15}/>{card.scenario_likes ?? 0}</span>
        <span aria-label={"리뷰 " + card.review_count + "개"}><Icon name="comment" size={15}/>{card.review_count}</span>{/if}
    </div>
  {/if}
  {#if detailed}
    {#if voice}<span><Icon name="clock" size={15}/>보이스 세션 · {voice}</span>{/if}
    {#if text}<span><Icon name="clock" size={15}/>텍스트 세션 · {text}</span>{/if}
    <div class="review-summary">
      <Icon name="book" size={15}/>리뷰 {card.review_count}건 ·
      <Stars score={card.rating} aggregate/>
    </div>
    {#each card.links ?? [] as link}
      <div class="related-link"><Icon name="link" size={15}/>
        <div>{link.name} · <a href={link.url} target="_blank" rel="noopener noreferrer">{link.url}</a></div>
      </div>
    {/each}
  {/if}
</div>

<style>
  .scenario-meta { display: grid; grid-template-columns: minmax(0, 1fr); gap: .45rem; }
  .byline { display: flex; align-items: baseline; flex-wrap: wrap; gap: .35rem .85rem; }
  .byline.stacked { display: grid; gap: .45rem; }
  .review-summary { display: flex; align-items: center; gap: .35rem; }
  .related-link { display: flex; align-items: baseline; gap: .35rem; max-width: 100%; overflow-wrap: anywhere; }
  .related-link :global(svg) { align-self: flex-start; margin-top: .15em; }
  .related-link a { color: var(--accent); text-decoration: underline; }
  .scenario-meta span { min-width: 0; overflow-wrap: anywhere; }
  .scenario-meta :global(svg) { flex-shrink: 0; }
</style>
