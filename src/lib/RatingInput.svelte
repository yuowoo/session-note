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
  <div class="selection">
    <output>{value != null ? value.toFixed(1) + "점" : "미평가"}</output>{#if !required}<button
      type="button"
      disabled={value == null}
      on:click={() => {
        value = undefined;
        hover = undefined;
      }}>평가하지 않음</button
    >{/if}
  </div>
</fieldset>

<style>
  .criterion-input { border: 0; padding: 0; margin: 0; }
  .primary-rating legend { font-size: 1.35rem; font-weight: 700; }
  .primary-rating .choices { font-size: clamp(2.4rem, 9vw, 3.5rem); height: 60px; }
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
