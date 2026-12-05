<script lang="ts">
  import Icon from "./Icon.svelte";
  import type { Card } from "./model";
  import { partyLabel, timeLabel } from "./scenario-search";

  export let card: Card;
  export let detailed = false;
  $: voice = timeLabel(card.voice_min, card.voice_max);
  $: text = detailed && timeLabel(card.text_min, card.text_max);
</script>

<div class="meta scenario-meta" class:detailed>
  {#if card.writer?.trim()}<span><Icon name="pen" size={15}/>라이터 · {card.writer}</span>{/if}
  {#if card.players > 0}<span><Icon name="users" size={15}/>{partyLabel(card)}</span>{/if}
  <span><Icon name="book" size={15}/>리뷰 {card.review_count}건</span>
  {#if voice}<span><Icon name="clock" size={15}/>보이스 세션 · {voice}</span>{/if}
  {#if text}<span><Icon name="clock" size={15}/>텍스트 세션 · {text}</span>{/if}
  {#if detailed}
    {#each card.links ?? [] as link}
      <div class="related-link"><Icon name="link" size={15}/>
        <div>{link.name} · <a href={link.url} target="_blank" rel="noopener noreferrer">{link.url}</a></div>
      </div>
    {/each}
  {/if}
</div>

<style>
  .scenario-meta { gap: .35rem .85rem; }
  .detailed { flex-direction: column; align-items: flex-start; }
  .related-link { display: flex; align-items: baseline; gap: .35rem; max-width: 100%; overflow-wrap: anywhere; }
  .related-link :global(svg) { align-self: flex-start; margin-top: .15em; }
  .related-link a { color: #205fa4; text-decoration: underline; }
  .scenario-meta span { min-width: 0; overflow-wrap: anywhere; }
  .scenario-meta :global(svg) { flex-shrink: 0; }
</style>
