<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import ReviewReport from "./ReviewReport.svelte";
  export let reportReviewId: number | null = null;
  let report: ReviewReport;
  export let busy: boolean;
  export let guest = false;
  const dispatch = createEventDispatcher<{edit: void; remove: void; reported: void}>();
  let root: HTMLDivElement, trigger: HTMLButtonElement;
  let open = false;
  function close() {
    open = false;
    trigger.focus({preventScroll: true});
  }
</script>
<svelte:window on:keydown={e => { if (open && e.key === "Escape") { e.preventDefault(); close(); } }}
  on:pointerdown={e => {
  if (open && e.target instanceof Node && !root.contains(e.target)) open = false;
}} />
<div class="review-options" bind:this={root}
  on:focusout={e => { if (!root.contains(e.relatedTarget as Node | null)) open = false; }}
  role="group" aria-label={guest ? "비회원 리뷰 옵션" : reportReviewId ? "리뷰 신고" : "내 리뷰 관리"}>
  <button type="button" class="review-more" bind:this={trigger}
    aria-label={reportReviewId && !guest ? "리뷰 신고" : "리뷰 관리 옵션"}
    aria-haspopup={reportReviewId && !guest ? "dialog" : undefined}
    aria-expanded={reportReviewId && !guest ? undefined : open}
    on:click={() => { if (reportReviewId && !guest) report.show(); else open = !open; }}>···</button>
  {#if open}<div class="review-options-list">
    <button type="button" disabled={busy} on:click={() => { close(); dispatch("edit"); }}>{guest ? "비밀번호로 수정" : "수정"}</button>
    <button type="button" disabled={busy} on:click={() => { close(); dispatch("remove"); }}>{guest ? "비밀번호로 삭제" : "삭제"}</button>
    {#if reportReviewId}<button type="button" on:click={() => { close(); report.show(); }}>신고</button>{/if}
  </div>{/if}
</div>

{#if reportReviewId}<ReviewReport rid={reportReviewId} bind:this={report} on:sent={() => dispatch("reported")} />{/if}
