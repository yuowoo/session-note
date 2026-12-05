<script lang="ts">
  import { createEventDispatcher, onMount, tick } from "svelte";
  import { demo, friendly, profile, session, rpc } from "./api";
  import { date, type Review, type ReviewComment } from "./model";
  import GuestStart from "./GuestStart.svelte";
  import CommentTools from "./CommentTools.svelte";
  let reporting = 0, reason = "", reported = 0;
  async function report(c:number) {
    if (busy) return;
    busy = true; error = "";
    try { await rpc("report_comment",{c,reason_in:reason}); reporting=0; reason=""; reported=c; }
    catch(e) { error=friendly(e); } finally { busy=false; }
  }
  export let review: Review;
  const dispatch = createEventDispatcher<{count:number}>();
  let rows: ReviewComment[] = [], loading = true, busy = false, error = "";
  let draft = "", target: ReviewComment | null = null, editing = false, nick = "";
  let input: HTMLTextAreaElement;
  function order(comments: ReviewComment[]) {
    const children = new Map<number, ReviewComment[]>();
    for (const c of comments) {
      if (c.parent === null) continue;
      const list = children.get(c.parent) ?? [];
      list.push(c);
      children.set(c.parent, list);
    }
    return comments.filter(c => c.parent === null).flatMap(c => [c, ...(children.get(c.id) ?? [])]);
  }
  async function load() {
    const items = $demo ? [] : await rpc<ReviewComment[]>("review_thread", {r: review.id, revealed: review.spoiler});
    rows = order(items);
    dispatch("count", items.filter(c => c.body !== null).length);
  }
  async function read() {
    error = "";
    loading = true;
    try { await load(); } catch (e) { error = friendly(e); }
    finally { loading = false; }
  }
  onMount(() => { void read(); });
  async function compose(c: ReviewComment | null, edit = false) {
    if (edit && c) nick = c.nickname ?? "";
    target = c;
    editing = edit;
    draft = edit ? c?.body ?? "" : "";
    await tick();
    input?.focus();
  }
  async function mutate(remove?: ReviewComment) {
    if (busy || !($profile || $session?.user.is_anonymous)) return;
    if (remove && !confirm("댓글을 삭제할까요? 달린 답글은 남습니다.")) return;
    busy = true;
    error = "";
    try {
      if (remove) await rpc("remove_review_comment", {r:review.id,c:remove.id});
      else await rpc($session?.user.is_anonymous ? "save_guest_comment" : "save_review_comment", { ...($session?.user.is_anonymous ? {nick} : {}), r:review.id,c:editing ? target?.id : null,
        parent:editing ? null : target?.id ?? null, content:draft.trim()});
      if (!remove || target?.id === remove.id) { target = null; editing = false; draft = ""; }
      await load();
    } catch (e) { error = friendly(e); }
    finally { busy = false; }
  }
</script>
<section class="review-thread" aria-label="댓글 목록">
  {#if loading}<p role="status">댓글을 불러오는 중…</p>
  {:else}
    {#each rows as c (c.id)}
      <article class="review-comment" class:is-reply={c.parent !== null}>
        {#if c.body === null}<p class="muted">{c.admin_hidden ? "관리자에 의해 삭제된 댓글입니다." : "삭제된 댓글입니다."}</p>
        {:else}
          <div class="comment-byline"><strong>{c.nickname}{c.guest_code ? " #"+c.guest_code+" · 비회원" : ""}</strong><time datetime={c.created_at}>{date(c.created_at)}</time>{#if c.admin_edited}<small>관리자에 의해 수정됨</small>{/if}</div>
          <p class="body">{c.body}</p>
          <div class="comment-actions">
            {#if c.parent === null}<button disabled={busy} on:click={() => compose(c)}>답글</button>{/if}
            {#if c.owned && !$profile?.admin}<button disabled={busy} on:click={() => compose(c,true)}>수정</button>
              <button disabled={busy} on:click={() => mutate(c)}>삭제</button>{/if}
            {#if $profile && !c.owned}<button on:click={() => {reporting=c.id;reason="";}}>신고</button>{/if}
          </div>
          {#if reported===c.id}<p role="status">신고가 접수되었습니다.</p>{/if}
          {#if reporting===c.id}<form class="comment-form" on:submit|preventDefault={() => report(c.id)}>
            <label>신고 사유<textarea bind:value={reason} maxlength="500" required></textarea></label>
            <div class="actions"><button type="button" on:click={() => reporting=0}>취소</button><button disabled={busy || !reason.trim()}>신고 접수</button></div>
          </form>{/if}
        {/if}
        {#if $profile?.admin}<CommentTools cid={c.id} body={c.body} hidden={c.admin_hidden} on:changed={read}/>{/if}
      </article>
    {:else}{#if !error}<p class="muted">아직 댓글이 없어요.</p>{/if}{/each}
  {/if}
  {#if error}<p role="alert">{error} <button on:click={read} disabled={busy}>다시 불러오기</button></p>{/if}
  {#if $profile || $session?.user.is_anonymous}
    <form class="comment-form" on:submit|preventDefault={() => mutate()}>
      {#if $session?.user.is_anonymous}<label>닉네임<input required maxlength="30" bind:value={nick}/></label>{/if}
      <label>{editing ? "댓글 수정" : target ? target.nickname + "님에게 답글" : "댓글 작성"}
        <textarea bind:this={input} bind:value={draft} disabled={busy} required maxlength="2000" rows="2"></textarea>
      </label>
      <div class="actions">
        {#if target}<button type="button" disabled={busy} on:click={() => compose(null)}>취소</button>{/if}
        <button class="primary" disabled={busy || !draft.trim()}>{editing ? "수정 저장" : target ? "답글 등록" : "댓글 등록"}</button>
      </div>
    </form>
  {:else}<GuestStart sid={review.sid}/>{/if}
</section>
