<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import ReviewReport from "./ReviewReport.svelte";
  export let reportReviewId: number | null = null;
  let report: ReviewReport;
  export let busy: boolean;
  export let guest = false;
  /** Admins also get moderation items, on any review. */
  export let admin = false;
  const dispatch = createEventDispatcher<{edit: void; remove: void; reported: void; admin: "edit" | "hide" | "purge"}>();
  // Own (or guest) reviews get edit/delete; a member's review opens the report dialog directly unless an admin is looking.
  $: own = guest || !reportReviewId;
  $: direct = !!reportReviewId && !guest && !admin;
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
    aria-label={direct ? "리뷰 신고" : "리뷰 관리 옵션"}
    aria-haspopup={direct ? "dialog" : undefined}
    aria-expanded={direct ? undefined : open}
    on:click={() => { if (direct) report.show(); else open = !open; }}>···</button>
  {#if open}<div class="review-options-list">
    {#if own}<button type="button" disabled={busy} on:click={() => { close(); dispatch("edit"); }}>{guest ? "비밀번호로 수정" : "수정"}</button>
    <button type="button" disabled={busy} on:click={() => { close(); dispatch("remove"); }}>{guest ? "비밀번호로 삭제" : "삭제"}</button>{/if}
    {#if reportReviewId && !admin}<button type="button" on:click={() => { close(); report.show(); }}>신고</button>{/if}
    {#if admin}<button type="button" disabled={busy} on:click={() => { close(); dispatch("admin", "edit"); }}>관리자 권한으로 수정</button>
      <button type="button" disabled={busy} on:click={() => { close(); dispatch("admin", "hide"); }}>관리자 권한으로 소프트 삭제</button>
      <button type="button" class="purge-button" disabled={busy} on:click={() => { close(); dispatch("admin", "purge"); }}>관리자 권한으로 영구 삭제</button>{/if}
  </div>{/if}
</div>

{#if reportReviewId}<ReviewReport rid={reportReviewId} bind:this={report} on:sent={() => dispatch("reported")} />{/if}
