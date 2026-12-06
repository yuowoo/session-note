<script lang="ts">
  import Skeleton from "./Skeleton.svelte";
  import { createEventDispatcher, onMount } from "svelte";
  import { rpc, friendly } from "./api";
  import type { Card } from "./model";
  import Markdown from "./Markdown.svelte";
  import { layoutReview } from "./markdown";
  import { kindLabels, actionLabels, type Kind, type Action } from "./content-kinds";
  type Section = { id: number; title: string | null; body: string };
  type Detail = { hidden: boolean; body?: string | null; title?: string; sections?: Section[]; nickname?: string;
    card?: Card; reviews?: number; comments?: number; messages?: number; likes?: number; replies?: number; admissions?: number };
  // One item's content and the admin actions on it; used by the content list and the report inbox.
  export let kind: Kind;
  export let id: number;
  /** In place on a public page: skip the preview and buttons and open this action's form right away. */
  export let initial: Action | null = null;
  const dispatch = createEventDispatcher<{ scenario: Card; changed: string; cancel: void }>();
  let detail: Detail | null = null, action: Action | null = null, showRaw = false;
  let title = "", body = "", reason = "", sections: Section[] = [];
  let busy = false, error = "";
  async function load() {
    error = "";
    try { detail = await rpc<Detail>("admin_content_detail", { kind_in: kind, item: id }); if (initial) start(initial); }
    catch (e) { error = friendly(e); }
  }
  function start(a: Action) {
    if (!detail) return;
    if (kind === "scenario" && a === "edit" && detail.card) { dispatch("scenario", detail.card); return; }
    action = a; body = detail.body ?? ""; title = detail.title ?? ""; reason = "";
    sections = (detail.sections ?? []).map(s => ({ ...s }));
  }
  async function submit() {
    if (!detail || !action || busy) return;
    if (action === "purge" && !confirm(kindLabels[kind] + " #" + id + "을(를) 영구 삭제할까요? 복구할 수 없습니다.")) return;
    busy = true; error = "";
    try {
      await rpc("admin_content_action", { kind_in: kind, item: id, action_in: action, expected: detail, changes: { title, body, reason, sections } });
      dispatch("changed", kindLabels[kind] + " #" + id + " · " + actionLabels[action] + "했어요.");
    } catch (e) { error = friendly(e); } finally { busy = false; }
  }
  onMount(load);
</script>
{#if detail}
  {#if !initial}
  {#if detail.nickname}<p>{detail.nickname}</p>{/if}
  {#if detail.body && kind === "review"}
    <!-- 리뷰 본문은 마크다운입니다. 신고 검토 때 숨은 기호까지 볼 수 있게 원문 보기를 둡니다. -->
    {#if showRaw}<p class="body">{detail.body}</p>{:else}
      {#each layoutReview(detail.body, detail.sections?.length ?? 0) as part (part.key)}
        {#if part.kind === "md"}<Markdown source={part.source} />
        {:else}{@const sec = detail.sections?.[part.index]}<div class="part"><small>스포일러 {part.index + 1}{sec?.title ? " · " + sec.title : ""}</small><Markdown source={sec?.body} profile="section" /></div>{/if}
      {/each}{/if}
    <button class="textbutton" aria-pressed={showRaw} on:click={() => (showRaw = !showRaw)}>{showRaw ? "서식 적용해 보기" : "마크다운 원문 보기"}</button>
  {:else if detail.body}<p class="body">{detail.body}</p>{/if}
  <div class="comment-actions">
    {#if kind !== "comment" || detail.body != null}<button disabled={busy} on:click={() => start("edit")}>수정</button>{/if}
    {#if detail.hidden}<button disabled={busy} on:click={() => start("restore")}>복구</button>
    {:else if kind !== "comment" || detail.body != null}<button disabled={busy} on:click={() => start("hide")}>소프트 삭제</button>{/if}
    <button class="purge-button" disabled={busy} on:click={() => start("purge")}>영구 삭제</button>
  </div>
  {/if}
  {#if action}<form class="comment-form" on:submit|preventDefault={submit}>
    {#if action === "edit"}
      {#if kind === "review"}<label>후기 제목<input maxlength="100" bind:value={title}></label>{/if}
      <label>본문<textarea required={kind !== "review" || !title.trim()} maxlength={kind === "review" ? 5000 : 2000} bind:value={body}></textarea>{#if kind === "review"}<small>마크다운 원문이에요. **굵게**, - 목록 같은 기호도 글자 수에 포함돼요. 한 줄 전체가 [[spoiler]]인 줄은 스포일러 블록 자리예요. 지우면 그 스포일러는 본문 끝에 표시돼요.</small>{/if}</label>
      {#each sections as s, i}<fieldset><legend>스포일러 {i + 1}</legend><label>제목<input maxlength="100" bind:value={s.title}></label>
        <label>내용<textarea required maxlength="5000" bind:value={s.body}></textarea></label></fieldset>{/each}
    {:else if action === "hide"}<p>공개 화면에서 숨깁니다. 관리자 화면에서 복구할 수 있습니다.</p>
      {#if kind === "comment"}<label>삭제 사유<textarea required maxlength="500" bind:value={reason}></textarea></label>{/if}
    {:else if action === "restore"}<p>소프트 삭제를 해제할까요?</p>
    {:else}<p role="alert">영구 삭제 후에는 복구할 수 없습니다.
      {#if kind === "scenario"}리뷰 {detail.reviews}개, 댓글·답글 {detail.comments}개, 커뮤니티 글 {detail.messages}개, 입장 기록 {detail.admissions}개와 관련 반응·신고 이력이 함께 삭제됩니다.
      {:else if kind === "review"}댓글·답글 {detail.comments}개, 좋아요 {detail.likes}개와 관련 신고·처리 이력도 삭제됩니다.
      {:else if kind === "comment"}연결된 답글 {detail.replies}개는 독립 댓글로 남습니다. 원문과 수정 이력, 신고 사유가 삭제됩니다.
      {:else}연결된 신고 기록도 삭제됩니다.{/if}</p>{/if}
    <div class="actions"><button type="button" disabled={busy} on:click={() => { action = null; if (initial) dispatch("cancel"); }}>취소</button>
      <button class:purge-button={action === "purge"} disabled={busy}>{actionLabels[action]} 확인</button></div>
  </form>{/if}
{:else if !error}<Skeleton lines={4} />{/if}
{#if error}<p role="alert">{error}</p>{/if}
