<script lang="ts">
  import Icon from "./Icon.svelte";
  import type { Card } from "./model";
  import { partyLabel, timeLabel } from "./scenario-search";

  export let card: Card;
  export let showTextTime = false;
  $: voice = timeLabel(card.voice_min, card.voice_max);
  $: text = showTextTime && timeLabel(card.text_min, card.text_max);
</script>

<div class="meta scenario-meta">
  {#if card.writer?.trim()}<span><Icon name="pen" size={15}/>라이터 · {card.writer}</span>{/if}
  {#if card.players > 0}<span><Icon name="users" size={15}/>{partyLabel(card)}</span>{/if}
  <span><Icon name="book" size={15}/>리뷰 {card.review_count}건</span>
  {#if voice}<span><Icon name="clock" size={15}/>보이스 세션 · {voice}</span>{/if}
  {#if text}<span><Icon name="clock" size={15}/>텍스트 세션 · {text}</span>{/if}
</div>

<style>
  .scenario-meta { gap: .35rem .85rem; }
  .scenario-meta span { min-width: 0; overflow-wrap: anywhere; }
  .scenario-meta :global(svg) { flex-shrink: 0; }
</style>
