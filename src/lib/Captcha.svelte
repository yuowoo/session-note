<script lang="ts">
  import { onMount } from "svelte";
  import { loadTurnstile, siteKey } from "./turnstile";
  export let verified: (token: string) => void;
  let node: HTMLDivElement, error = "";
  onMount(() => {
    let active = true, cleanup = () => {};
    loadTurnstile().then(widget => {
      if (!active) return;
      const id = widget.render(node, {
        sitekey: siteKey, size: "flexible", callback: verified,
        "expired-callback": () => verified(""),
        "error-callback": () => { verified(""); error = "자동 작성 방지 확인에 실패했어요. 다시 시도해 주세요."; }
      });
      cleanup = () => widget.remove(id);
    }).catch(e => error = e.message);
    return () => { active = false; cleanup(); };
  });
</script>
<div bind:this={node}></div>
{#if error}<small role="alert">{error}</small>{/if}
