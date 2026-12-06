<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import { friendly, rpc } from "./api";
  export let cid: number;
  export let body: string | null;
  export let hidden = false, pending = false;
  /** false: no buttons of its own; the comment's "···" menu calls open() and only the form shows here. */
  export let inline = true;
  const dispatch = createEventDispatcher<{changed:void}>();
  let mode = "", input = "", original: string | null = null, busy = false, error = "";
  export function open(action:string) {
    if (action === "purge" && !confirm("댓글을 영구 삭제할까요? 원문과 수정 이력, 신고 사유는 복구할 수 없습니다. 연결된 답글은 독립 댓글로 남습니다.")) return;
    mode = action; original = body; input = action === "edit" ? body ?? "" : ""; error = "";
    if (mode === "purge") void submit();
  }
  async function submit() {
    if (busy) return;
    busy = true; error = "";
    try {
      await rpc("moderate_comment",{c:cid,decision:mode,content:mode==="edit"?input:null,
        reason_in:mode==="hide"?input:null,expected_body:original});
      mode = ""; input = ""; original = null; dispatch("changed");
    } catch(e) { error = friendly(e); }
    finally { busy = false; }
  }
</script>
{#if inline}<details class="moderator-tools">
  <summary>관리자 처리</summary>
  <div class="comment-actions">
    {#if body !== null}<button on:click={() => open("edit")} disabled={busy}>댓글 수정</button>
      <button on:click={() => open("hide")} disabled={busy}>소프트 삭제</button>{/if}
    {#if hidden}<button on:click={() => open("restore")} disabled={busy}>복구</button>{/if}
    <button class="purge-button" on:click={() => open("purge")} disabled={busy}>영구 삭제</button>
    {#if pending}<button on:click={() => open("dismiss")} disabled={busy}>신고 기각</button>{/if}
  </div>
  {@render form()}
</details>{:else}{@render form()}{/if}
{#snippet form()}
  {#if mode && mode!=="purge"}<form class="comment-form" on:submit|preventDefault={submit}>
    {#if mode==="edit" || mode==="hide"}
      <label>{mode==="edit"?"수정할 댓글":"삭제 사유"}<textarea required maxlength={mode==="edit"?2000:500} bind:value={input}></textarea></label>

    {:else}<p>{mode==="restore"?"숨긴 댓글과 작성자를 다시 공개할까요?":"이 댓글에 대기 중인 신고를 모두 기각할까요?"}</p>{/if}
    <div class="actions"><button type="button" disabled={busy} on:click={() => open("")}>취소</button>
      <button disabled={busy || (["edit","hide"].includes(mode) && !input.trim())}>처리 확인</button></div>
  </form>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
{/snippet}
