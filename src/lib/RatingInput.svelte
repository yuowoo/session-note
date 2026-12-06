<script lang="ts">
  import Stars from "./Stars.svelte";
  export let name: string;
  export let title: string;
  export let description: string;
  export let value: number | undefined = undefined;
  export let required = false;
  let hover: number | undefined;
  $: display = hover ?? value;
</script>

<fieldset class="criterion-input" class:primary-rating={required}>
  <legend>{title}</legend><small>{description}</small>
  <div class="rating-row">
  <div class="choices">
    <span aria-hidden="true"><Stars score={display ?? 0} showNumber={false} /></span>
    <div class="targets">
      {#each [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as n}
        <input
          type="radio"
          {name} required={required && value !== 0}
          value={n}
          bind:group={value}
          aria-label={n + "점"}
          title={n + "점"}
          on:pointerenter={(e) => {
            if (e.pointerType === "mouse") hover = n;
          }}
          on:pointerleave={() => (hover = undefined)}
          on:keydown={() => (hover = undefined)}
        />
      {/each}
    </div>
  </div>
  <!-- Only a given score shows its number and a way to clear it; unrated items stay quiet. -->
  <div class="selection">
    {#if value != null}<output>{value.toFixed(1)}점</output>{#if !required}<button
      type="button" class="textbutton"
      on:click={() => {
        value = undefined;
        hover = undefined;
      }}>평가 지우기</button
    >{/if}{:else}<output class="unrated">{required ? "별을 눌러 평가해 주세요" : "선택 안 함"}</output>{/if}
  </div>
  </div>
</fieldset>

<style>
  .criterion-input { border: 0; padding: 0; margin: 0; }
  .unrated { color: var(--muted); font-size: .85rem; }
  /* The overall score is the one required rating: give it a panel, bigger stars and a large number beside them. */
  .primary-rating {
    background: #f6efe6; border-radius: 14px; padding: 1rem 1.15rem 1.1rem;
  }
  .primary-rating legend { float: left; width: 100%; padding: 0; font-size: 1.15rem; font-weight: 800; }
  .primary-rating legend + small { clear: both; margin-bottom: .35rem; }
  .primary-rating .rating-row { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem 1rem; }
  .primary-rating .choices { font-size: clamp(2.2rem, 9vw, 4.2rem); height: 72px; }
  .primary-rating .selection output:not(.unrated) {
    font-family: "Noto Serif KR", Georgia, serif; font-size: clamp(1.5rem, 6vw, 2.4rem); font-weight: 800; color: var(--accent); line-height: 1;
  }
  .primary-rating .unrated { font-size: .95rem; }
  .criterion-input {
    min-width: 0;
  }
  .criterion-input small {
    display: block;
  }
  .choices {
    position: relative;
    width: fit-content;
    max-width: 100%;
    font-size: clamp(1.7rem, 7vw, 2.6rem);
    line-height: 1;
    display: flex;
    height: 48px;
    align-items: center;
  }
  .targets {
    display: grid;
    position: absolute;
    inset: 0;
    grid-template-columns: repeat(10, 1fr);
  }
  .targets input {
    appearance: none;
    border: 0;
    border-radius: 2px;
    margin: 0;
    padding: 0;
    background: transparent;
    width: 100%;
    height: 100%;
    cursor: pointer;
  }
  .targets input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .selection {
    display: flex;
    align-items: center;
    flex-wrap: wrap; gap: 0.65rem;
    font-size: 0.88rem;
  }
  .selection button {
    font-size: 0.8rem;
    padding: 0.3rem 0.5rem;
  }
</style>
