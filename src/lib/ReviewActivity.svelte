<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import { friendly, profile, rpc } from "./api";
  import type { Activity, Review } from "./model";
  import Icon from "./Icon.svelte";
  import ReviewThread from "./ReviewThread.svelte";
  export let review: Review;
  export let locked: boolean;
  /** A comment to open the thread at, e.g. from a notification. */
  export let focus = 0;
  const dispatch = createEventDispatcher<{change: Partial<Activity>}>();
  let open = false, saving = false, hint = "", needsLogin = false, lockedHint = false;
  $: if (focus && !locked) open = true;
  $: if (locked) open = false;
  $: if (!locked) lockedHint = false;
  function toggleThread() {
    needsLogin = false;
    hint = "";
    lockedHint = locked && !lockedHint;
    if (!locked) open = !open;
  }
  async function like() {
    hint = "";
    lockedHint = false;
    needsLogin = !$profile;
    if (needsLogin || saving) return;
    saving = true;
    try {
      const activity = await rpc<Activity>("set_review_like", {r: review.id, wanted: !review.liked});
      dispatch("change", activity);
    } catch (e) { hint = friendly(e); }
    finally { saving = false; }
  }
</script>
<div class="review-reactions" role="group" aria-label="리뷰 반응">
  <button class="reaction" class:hearted={review.liked} aria-label={"좋아요 " + (review.likes ?? 0) + "개"}
    aria-pressed={review.liked ?? false} disabled={saving} on:click={like}>
    <Icon name="heart" size={17}/>{review.likes ?? 0}
  </button>
  <button class="reaction" aria-label={"댓글 " + (review.comments ?? 0) + "개"} aria-controls={"feedback-"+review.id} aria-expanded={open || (locked && lockedHint)}
    on:click={toggleThread}><Icon name="comment" size={17}/>댓글 {review.comments ?? 0}</button>
</div>
<div id={"feedback-"+review.id} class="review-feedback" hidden={!(needsLogin || (locked && lockedHint) || hint || (open && !locked))}>
  {#if needsLogin}<span role="status">좋아요를 누르려면 <a href={"#/login?to="+review.sid}>로그인</a>해 주세요.</span>
  {:else if lockedHint && locked}<span role="status">스포일러 리뷰를 열면 댓글을 볼 수 있어요.</span>
  {:else if hint}<span role="status">{hint}</span>{/if}

{#if open && !locked}
  <ReviewThread {review} {focus} on:count={e => dispatch("change", {comments:e.detail})}/>
{/if}
</div>
