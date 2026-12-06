<script lang="ts">
  import Skeleton from "./Skeleton.svelte";
  import { createEventDispatcher, onMount } from "svelte";
  import { rpc, friendly } from "./api";
  import { date } from "./model";
  import { toast } from "./toast";
  import { openInquiries } from "./notifications";
  // Inquiries sent from the credits page. Open ones come first; closing one clears its contact.
  type Kind = "bug" | "takedown" | "other";
  type Inquiry = { id: number; kind: Kind; sid: number | null; scenario: string | null; body: string; contact: string | null;
    member: boolean; nickname: string | null; answer: string | null; answered_at: string | null; closed_at: string | null; created_at: string };
  const kindNames: Record<Kind, string> = { bug: "오류·개선 제안", takedown: "게시 중단 요청", other: "기타" };
  const dispatch = createEventDispatcher<{ count: number }>();
  let rows: Inquiry[] = [], loading = true, error = "", view: "open" | "closed" = "open", filter: Kind | "" = "";
  let open = 0, answer = "", busy = false;
  $: shown = rows.filter(r => (view === "open") === !r.closed_at && (!filter || r.kind === filter));
  $: openCount = rows.filter(r => !r.closed_at).length;
  export async function load() {
    loading = true; error = "";
    try {
      rows = await rpc<Inquiry[]>("admin_inquiries");
      const waiting = rows.filter(r => !r.closed_at).length;
      openInquiries.set(waiting);
      dispatch("count", waiting);
    } catch (e) { error = friendly(e); }
    finally { loading = false; }
  }
  function toggle(r: Inquiry) {
    open = open === r.id ? 0 : r.id;
    answer = open ? r.answer ?? "" : "";
  }
  async function act(task: () => Promise<unknown>, message: string) {
    if (busy) return;
    busy = true;
    try { await task(); toast(message); await load(); }
    catch (e) { toast(friendly(e)); }
    finally { busy = false; }
  }
  const reply = (r: Inquiry) => act(() => rpc("admin_answer_inquiry", { i: r.id, answer_in: answer }),
    r.member ? "답변을 저장했어요. 보낸 분께 알림이 가요." : "답변을 저장했어요.");
  const close = (r: Inquiry, closed: boolean) => act(async () => { await rpc("admin_close_inquiry", { i: r.id, closed }); open = 0; },
    closed ? "처리 완료로 옮겼어요." : "다시 열었어요.");
  const remove = (r: Inquiry) => confirm("이 제보를 영구 삭제할까요? 되돌릴 수 없어요.")
    && act(async () => { await rpc("admin_delete_inquiry", { i: r.id }); open = 0; }, "제보를 삭제했어요.");
  onMount(load);
</script>
<section class="panel stack inquiry-inbox">
  <h2>받은 제보</h2>
  <div class="inquiry-tools">
    <div class="segmented" role="group" aria-label="처리 상태">
      <button type="button" aria-pressed={view === "open"} on:click={() => (view = "open")}>새 제보{#if openCount}<span class="tab-count">{openCount}</span>{/if}</button>
      <button type="button" aria-pressed={view === "closed"} on:click={() => (view = "closed")}>처리 완료</button>
    </div>
    <select aria-label="제보 종류" bind:value={filter}><option value="">모든 종류</option>
      {#each Object.entries(kindNames) as [k, label]}<option value={k}>{label}</option>{/each}</select>
  </div>
  {#if error}<p role="alert">{error} <button on:click={load}>다시 불러오기</button></p>
  {:else if loading && !rows.length}<Skeleton lines={3} />
  {:else}
    {#each shown as r (r.id)}<article class="report-row">
      <div class="report-line">
        <span class="report-kind" data-kind={r.kind}>{kindNames[r.kind]}</span>
        <span class="report-reason">{r.body}</span>
        <small class="report-date">{date(r.created_at)}</small>
        <button type="button" aria-expanded={open === r.id} on:click={() => toggle(r)}>{open === r.id ? "닫기" : "열기"}</button>
      </div>
      {#if open === r.id}<div class="report-detail inquiry-detail">
        <p class="muted">보낸 사람 · {r.member ? (r.nickname ?? "회원") + " (회원)" : "비회원"}{#if r.scenario} · 관련 시나리오 <a href={"#/scenario/" + r.sid}>{r.scenario}</a>{/if}</p>
        <p class="body">{r.body}</p>
        {#if r.contact}<p>회신 연락처 · <strong>{r.contact}</strong> <small class="muted">(처리 완료하면 지워져요)</small></p>{/if}
        <label><span>답변{#if !r.member}<small class="muted"> · 비회원은 알림을 받지 못해요. 연락처로 직접 알려 주세요.</small>{/if}</span>
          <textarea bind:value={answer} rows="3" maxlength="2000" disabled={busy}></textarea></label>
        {#if r.answered_at}<small class="muted">마지막 답변 · {date(r.answered_at)}</small>{/if}
        <div class="actions">
          <button type="button" class="purge-button" disabled={busy} on:click={() => remove(r)}>영구 삭제</button>
          {#if r.closed_at}<button type="button" disabled={busy} on:click={() => close(r, false)}>다시 열기</button>
          {:else}<button type="button" disabled={busy} on:click={() => close(r, true)}>처리 완료</button>{/if}
          <button type="button" class="primary" disabled={busy || !answer.trim()} on:click={() => reply(r)}>답변 저장</button>
        </div>
      </div>{/if}
    </article>{:else}<p class="muted">{view === "open" ? "새 제보가 없어요." : "처리 완료한 제보가 없어요."}</p>{/each}
  {/if}
</section>
