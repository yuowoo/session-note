<script lang="ts">
  import Skeleton from "./Skeleton.svelte";
  import { createEventDispatcher, onMount, tick } from "svelte";
  import { demo, friendly, profile, rpc } from "./api";
  import { date, type Review, type ReviewComment } from "./model";
  import CommentTools from "./CommentTools.svelte";
  import Icon from "./Icon.svelte";
  import CommentMenu from "./CommentMenu.svelte";
  // One "···" menu per comment, like reviews: own edit/delete, report, and admin moderation.
  let tools: Record<number, CommentTools> = {};
  function menuFor(c: ReviewComment, admin: boolean, member: boolean) {
    const items: { key: string; label: string; danger?: boolean }[] = [];
    const live = !isDeleted(c);
    if (live && c.owned && !admin) items.push({ key: "own-edit", label: "수정" }, { key: "own-remove", label: "삭제" });
    if (live && member && !c.owned && !admin) items.push({ key: "report", label: "신고" });
    if (admin) {
      if (live) items.push({ key: "edit", label: "관리자 권한으로 수정" }, { key: "hide", label: "관리자 권한으로 소프트 삭제" });
      if (c.admin_hidden) items.push({ key: "restore", label: "관리자 권한으로 복구" });
      items.push({ key: "purge", label: "관리자 권한으로 영구 삭제", danger: true });
    }
    return items;
  }
  function pick(c: ReviewComment, key: string) {
    if (key === "own-edit") void compose(c, true);
    else if (key === "own-remove") void mutate(c);
    else if (key === "report") { reporting = c.id; reason = ""; }
    else tools[c.id]?.open(key);
  }
  import { toast } from "./toast";
  let reporting = 0, reason = "";
  async function report(c:number) {
    if (busy) return;
    busy = true; error = "";
    try { await rpc("report_comment",{c,reason_in:reason}); reporting=0; reason=""; toast("신고가 접수됐어요."); }
    catch(e) { error=friendly(e); } finally { busy=false; }
  }
  export let review: Review;
  /** A comment to scroll to and highlight once the thread loads. */
  export let focus = 0;
  const dispatch = createEventDispatcher<{count:number}>();
  let rows: ReviewComment[] = [], loading = true, busy = false, error = "";
  let draft = "", target: ReviewComment | null = null, editing = false, loginHint = false, hideDraft = false;
  // Spoiler comments: text fetched one at a time when the reader opens it.
  let opened: Record<number, string> = {};
  const isDeleted = (c: ReviewComment) => c.deleted ?? c.body === null;
  async function openSpoiler(c: ReviewComment) {
    if (busy) return;
    busy = true; error = "";
    try { opened = { ...opened, [c.id]: await rpc<string>("open_review_comment", { c: c.id }) }; }
    catch (e) { error = friendly(e); } finally { busy = false; }
  }
  function closeSpoiler(c: ReviewComment) { const { [c.id]: _, ...rest } = opened; opened = rest; }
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
    if (focus) {
      await tick();
      const target = document.getElementById("comment-" + focus);
      target?.scrollIntoView({ block: "center" });
      target?.classList.add("comment-focus");
    }
  }
  onMount(() => { void read(); });
  async function compose(c: ReviewComment | null, edit = false) {
    if (!$profile) { loginHint = true; return; }
    target = c;
    editing = edit;
    draft = edit ? c?.body ?? "" : "";
    hideDraft = edit ? !!c?.spoiler : false;
    await tick();
    input?.focus();
  }
  async function mutate(remove?: ReviewComment) {
    if (busy || !$profile) return;
    if (remove && !confirm("댓글을 삭제할까요? 달린 답글은 남습니다.")) return;
    busy = true;
    error = "";
    const done = remove ? "댓글을 삭제했어요." : editing ? "댓글을 수정했어요." : target ? "답글을 등록했어요." : "댓글을 등록했어요.";
    try {
      if (remove) await rpc("remove_review_comment", {r:review.id,c:remove.id});
      else await rpc("save_review_comment", {r:review.id,c:editing ? target?.id : null,
        parent:editing ? null : target?.id ?? null, content:draft.trim(), hidden:hideDraft});
      if (!remove || target?.id === remove.id) { target = null; editing = false; draft = ""; hideDraft = false; }
      await load();
      toast(done);
    } catch (e) { error = friendly(e); }
    finally { busy = false; }
  }
</script>
{#snippet composer()}
    <form class="comment-form" on:submit|preventDefault={() => mutate()}>
      <label>{editing ? "댓글 수정" : target ? target.nickname + "님에게 답글" : "댓글 작성"}
        <textarea bind:this={input} bind:value={draft} disabled={busy} required maxlength="2000" rows="2"></textarea>
      </label>
      <label class="check"><input type="checkbox" bind:checked={hideDraft} disabled={busy} />{target && !editing ? "답글" : "댓글"}을 스포일러로 숨기기</label>
      <div class="actions">
        {#if target}<button type="button" disabled={busy} on:click={() => compose(null)}>취소</button>{/if}
        <button class="primary" disabled={busy || !draft.trim()}>{editing ? "수정 저장" : target ? "답글 등록" : "댓글 등록"}</button>
      </div>
    </form>
{/snippet}
<section class="review-thread" aria-label="댓글 목록">
  {#if loading}<Skeleton compact lines={2} label="댓글을 불러오는 중" />
  {:else}
    {#each rows as c (c.id)}
      <article class="review-comment" id={"comment-" + c.id} class:is-reply={c.parent !== null}>
        {#if isDeleted(c)}<div class="comment-byline"><p class="muted">{c.admin_hidden ? "관리자에 의해 삭제된 댓글입니다." : "삭제된 댓글입니다."}</p>
          <CommentMenu items={menuFor(c, !!$profile?.admin, !!$profile)} {busy} on:pick={e => pick(c, e.detail)} /></div>
        {:else}
          <div class="comment-byline"><strong>{c.nickname}</strong><time datetime={c.created_at}>{date(c.created_at)}</time>{#if c.spoiler}<span class="spoiler-chip">스포일러</span>{/if}{#if c.admin_edited}<small>관리자에 의해 수정됨</small>{/if}
            <CommentMenu items={menuFor(c, !!$profile?.admin, !!$profile)} {busy} on:pick={e => pick(c, e.detail)} /></div>
          {#if c.body !== null}<p class="body">{#if c.reply_to_nickname}<span class="mention">@{c.reply_to_nickname}</span> {/if}{c.body}</p>
          {:else if opened[c.id] !== undefined}<p class="body">{#if c.reply_to_nickname}<span class="mention">@{c.reply_to_nickname}</span> {/if}{opened[c.id]}</p>
            <button type="button" class="textbutton comment-spoiler-hide" on:click={() => closeSpoiler(c)}>스포일러 다시 가리기</button>
          {:else}<button type="button" class="spoiler-cover" disabled={busy} on:click={() => openSpoiler(c)}><Icon name="lock" size={16} />스포일러가 포함된 {c.parent === null ? "댓글" : "답글"} 보기</button>{/if}
          <div class="comment-actions"><button class="textbutton" disabled={busy} on:click={() => compose(c)}>답글</button></div>
          {#if reporting===c.id}<form class="comment-form" on:submit|preventDefault={() => report(c.id)}>
            <label>신고 사유<textarea bind:value={reason} maxlength="500" required></textarea></label>
            <div class="actions"><button type="button" on:click={() => reporting=0}>취소</button><button disabled={busy || !reason.trim()}>신고 접수</button></div>
          </form>{/if}
        {/if}
        {#if $profile && target?.id === c.id && !editing}<div class="reply-composer"><span class="reply-arrow" aria-hidden="true"></span>{@render composer()}</div>{/if}
        {#if $profile?.admin}<CommentTools bind:this={tools[c.id]} inline={false} cid={c.id} body={c.body} hidden={c.admin_hidden} on:changed={read}/>{/if}
      </article>
    {:else}{#if !error}<p class="muted">아직 댓글이 없어요.</p>{/if}{/each}
  {/if}
  {#if error}<p role="alert">{error} <button on:click={read} disabled={busy}>다시 불러오기</button></p>{/if}
  {#if $profile}
    {#if !target || editing}{@render composer()}{/if}
  {:else}<p class="muted" role="status">{loginHint ? "답글을 작성하려면" : "댓글을 작성하려면"} <a href={"#/login?to="+review.sid}>로그인</a>해 주세요.</p>{/if}
</section>
