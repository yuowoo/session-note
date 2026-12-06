<script lang="ts">
  import { friendly, rpc } from "./api";
  import { createEventDispatcher } from "svelte";
  export let rid: number;
  let dialog: HTMLDialogElement;
  let reason = "", error = "", busy = false;
  const dispatch = createEventDispatcher<{ sent: void }>();
  export function show() {
    reason = error = "";
    dialog.showModal();
  }
  async function submit() {
    if (busy || !reason.trim()) return;
    busy = true;
    error = "";
    try {
      await rpc("report_item", { r: rid, m: null, reason_in: reason.trim() });
      dialog.close();
      dispatch("sent");
    } catch (e) { error = friendly(e); }
    finally { busy = false; }
  }
</script>

<dialog bind:this={dialog} aria-labelledby={"report-title-" + rid} on:cancel={e => { if (busy) e.preventDefault(); }}>
  <form class="stack" on:submit|preventDefault={submit}>
    <h3 id={"report-title-" + rid}>리뷰 신고</h3>
    <label>신고 사유<textarea required maxlength="500" rows="3" bind:value={reason}></textarea></label>
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" disabled={busy} on:click={() => dialog.close()}>취소</button>
      <button class="primary" disabled={busy || !reason.trim()}>신고 접수</button>
    </div>
  </form>
</dialog>

<style>
  dialog { color: var(--ink); width: min(26rem, calc(100% - 2rem)); border: 1px solid var(--line); border-radius: .65rem; padding: 1.25rem; background: var(--surface); }
  dialog::backdrop { background: #28263a66; }
  h3 { margin: 0; }
</style>
