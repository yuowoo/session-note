<script lang="ts">
  export let score: number | null | undefined;
  export let aggregate = false;
  export let showNumber = true;
  $: halves = Math.round((score ?? 0) * 2);
</script>

{#if score == null && !aggregate}<span class="unrated">미평가</span>{:else}<span
  class="score"
  role="img"
  aria-label={score == null ? "평균 점수 없음" : score.toFixed(1) + "점 / 5점"}
>
  <span class="glyphs" aria-hidden="true">
    {#each [0, 1, 2, 3, 4] as i}<span class="cell"
        >☆<span
          class="fill"
          style:width={Math.min(2, Math.max(0, halves - i * 2)) * 50 + "%"}
          >★</span
        ></span
      >{/each}
  </span>
  {#if showNumber}<small aria-hidden="true"
      >{score == null ? "-" : score.toFixed(1)}</small
    >{/if}
</span>{/if}

<style>
  .unrated { color: var(--muted); font-size: .875rem; font-weight: normal; }
  .score,
  .glyphs {
    display: inline-flex;
    align-items: center;
    gap: 0;
    white-space: nowrap;
  }
  .score {
    gap: 0.35rem;
    color: var(--accent);
  }
  .glyphs {
    font-family: Arial, sans-serif;
    line-height: 1;
    font-weight: normal;
  }
  .score > small {
    font-family: var(--display);
    font-size: 1.05em;
    font-weight: 400;
  }
  .score .cell {
    display: block;
    position: relative;
    width: 1em;
    text-align: center;
  }
  .cell .fill {
    display: block;
    position: absolute;
    inset: 0 auto 0 0;
    overflow: hidden;
    text-align: left;
  }
</style>
