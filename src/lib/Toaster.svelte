<script lang="ts">
  import { currentToast, dismissToast } from "./toast";
  import { fly } from "svelte/transition";
  // The gauge is a CSS animation; pausing it on hover also pauses the timer, which ends on animationend.
  let paused = false;
  function act() { const run = $currentToast?.action?.run; dismissToast(); run?.(); }
</script>
<div class="toast-region" role="status" aria-live="polite">
  {#if $currentToast}{#key $currentToast.id}
    <div class="toast" role="group" aria-label="알림" transition:fly={{ y: 16, duration: 180 }}
      on:mouseenter={() => (paused = true)} on:mouseleave={() => (paused = false)}
      on:focusin={() => (paused = true)} on:focusout={() => (paused = false)}>
      <span class="toast-check" aria-hidden="true">✓</span>
      <span class="toast-message">{$currentToast.message}</span>
      {#if $currentToast.action}<button type="button" class="toast-action" on:click={act}>{$currentToast.action.label}</button>{/if}
      <button type="button" class="toast-close" aria-label="알림 닫기" on:click={dismissToast}>×</button>
      <span class="toast-gauge" class:paused style:animation-duration={$currentToast.ms + "ms"} on:animationend={dismissToast}></span>
    </div>
  {/key}{/if}
</div>
<style>
  .toast-region { position: fixed; left: 0; right: 0; bottom: max(1rem, env(safe-area-inset-bottom)); z-index: 50;
    display: flex; justify-content: center; padding: 0 1rem; pointer-events: none; }
  .toast { position: relative; overflow: hidden; pointer-events: auto; display: flex; align-items: center; gap: .6rem;
    width: min(100%, 26rem); padding: .8rem .8rem 1rem 1rem; border: 1px solid var(--line); border-radius: 12px;
    background: var(--surface); color: var(--ink); box-shadow: 0 8px 28px #28263a26; font-weight: 600; }
  .toast-check { display: grid; place-items: center; flex-shrink: 0; width: 1.5rem; height: 1.5rem; border-radius: 50%;
    background: var(--success); color: #fff; font-size: .85rem; font-weight: 900; }
  .toast-message { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .toast-action { flex-shrink: 0; padding: .3rem .7rem; border: 0; border-radius: 999px; background: var(--accent); color: #fff; font-weight: 800; }
  .toast-close { flex-shrink: 0; padding: 0 .3rem; border: 0; background: none; color: var(--muted); font-size: 1.25rem; line-height: 1; }
  .toast-gauge { position: absolute; left: 0; bottom: 0; height: 4px; width: 100%; background: var(--success); transform-origin: left;
    animation-name: toast-drain; animation-timing-function: linear; animation-fill-mode: forwards; }
  .toast-gauge.paused { animation-play-state: paused; }
  @keyframes toast-drain { from { transform: scaleX(1); } to { transform: scaleX(0); } }
  @media (prefers-reduced-motion: reduce) { .toast-gauge { opacity: .5; } }
</style>
