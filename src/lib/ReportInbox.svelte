<script lang="ts">
  import Skeleton from "./Skeleton.svelte";
  import { createEventDispatcher, onMount } from "svelte";
  import { rpc, friendly } from "./api";
  import { date } from "./model";
  import ContentDetail from "./ContentDetail.svelte";
  import CommentTools from "./CommentTools.svelte";
  import { toast } from "./toast";
  type Report = { id: number; rid: number | null; mid: number | null; reason: string; created_at: string };
  type Status = "pending" | "edit" | "hide" | "restore" | "purge" | "dismiss";
  type CommentRow = { cid: number; nickname: string | null; body: string | null; admin_hidden: boolean | null; pending: boolean;
    reports: { id: number; reason: string | null; status: Status; created_at: string }[];
    history: { action: Status; actor: string | null; nickname: string | null; created_at: string; before_body: string | null; after_body: string | null; reason: string | null }[] };
  type Entry = { key: string; kind: "review" | "message" | "comment"; id: number; reasons: string[]; at: string; comment?: CommentRow };
  const kindNames = { review: "리뷰", message: "완주자 방 글", comment: "댓글" };
  const statusNames: Record<Status, string> = { pending: "접수", edit: "수정", hide: "소프트 삭제", restore: "복구", purge: "영구 삭제", dismiss: "기각" };
  // Reports on reviews, community posts and comments arrive from two RPCs; they are shown as one list.
  const dispatch = createEventDispatcher<{ count: number; changed: void }>();
  let entries: Entry[] = [], history: CommentRow[] = [], open = "", loading = true, error = "";
  function group(reports: Report[], kind: "review" | "message", pick: (r: Report) => number | null): Entry[] {
    const byId = new Map<number, Entry>();
    for (const r of reports) {
      const id = pick(r);
      if (id == null) continue;
      const entry = byId.get(id) ?? { key: kind + id, kind, id, reasons: [], at: r.created_at };
      entry.reasons.push(r.reason);
      if (r.created_at > entry.at) entry.at = r.created_at;
      byId.set(id, entry);
    }
    return [...byId.values()];
  }
  export async function load() {
    loading = true; error = "";
    try {
      const [m, comments] = await Promise.all([
        rpc<{ reports: Report[] }>("moderation"),
        rpc<CommentRow[]>("comment_moderation"),
      ]);
      const pending = comments.filter(c => c.pending).map(c => {
        const waiting = c.reports.filter(r => r.status === "pending");
        return { key: "comment" + c.cid, kind: "comment" as const, id: c.cid, comment: c,
          reasons: waiting.map(r => r.reason ?? "사유 없음"), at: waiting.map(r => r.created_at).sort().at(-1) ?? "" };
      });
      entries = [...group(m.reports, "review", r => r.rid), ...group(m.reports, "message", r => r.mid), ...pending]
        .sort((a, b) => b.at.localeCompare(a.at));
      history = comments.filter(c => !c.pending && c.history.length);
      if (!entries.some(e => e.key === open)) open = "";
      dispatch("count", entries.length);
    } catch (e) { error = friendly(e); }
    finally { loading = false; }
  }
  async function changed(message = "처리했어요.") {
    toast(message);
    open = "";
    await load();
    dispatch("changed");
  }
  onMount(load);
</script>
<section class="panel stack report-inbox">
  <h2>받은 신고</h2>
  {#if error}<p role="alert">{error} <button on:click={load}>다시 불러오기</button></p>
  {:else if loading && !entries.length}<Skeleton lines={3} />
  {:else}
    {#each entries as e (e.key)}<article class="report-row">
      <div class="report-line">
        <span class="report-kind">{kindNames[e.kind]}</span>
        <span class="report-reason">{e.reasons.join(" · ")}{#if e.reasons.length > 1} <small>({e.reasons.length}건)</small>{/if}</span>
        <small class="report-date">{e.at ? date(e.at) : ""}</small>
        <button type="button" aria-expanded={open === e.key} on:click={() => (open = open === e.key ? "" : e.key)}>{open === e.key ? "닫기" : "열기"}</button>
      </div>
      {#if open === e.key}<div class="report-detail">
        {#if e.comment}
          {#if e.comment.nickname}<p>{e.comment.nickname}</p>{/if}
          <p class="body">{e.comment.body ?? (e.comment.admin_hidden ? "관리자에 의해 삭제된 댓글입니다." : "삭제된 댓글입니다.")}</p>
          {#if e.comment.admin_hidden !== null}<CommentTools cid={e.id} body={e.comment.body} hidden={e.comment.admin_hidden} pending on:changed={() => changed()} />{/if}
        {:else}<ContentDetail kind={e.kind} id={e.id} on:changed={ev => changed(ev.detail)} />{/if}
      </div>{/if}
    </article>{:else}<p class="muted">처리할 신고가 없어요.</p>{/each}
  {/if}
  {#if history.length}<details class="report-history"><summary>처리 이력 · 댓글 {history.length}건</summary>
    {#each history as row (row.cid)}<article class="moderation-record">
      <strong>댓글 #{row.cid}</strong>
      <p class="body">{row.body ?? (row.admin_hidden ? "관리자에 의해 삭제된 댓글입니다." : "삭제된 댓글입니다.")}</p>
      {#each row.history as entry}<p><b>{statusNames[entry.action]}</b> · {date(entry.created_at)} · {entry.nickname ?? (entry.actor ? "관리자" : "탈퇴한 사용자")}
        {#if entry.reason} · 사유: {entry.reason}{/if}</p>
        {#if entry.before_body}<p class="body">원문 · {entry.before_body}</p>{/if}
        {#if entry.after_body}<p class="body">수정문 · {entry.after_body}</p>{/if}{/each}
    </article>{/each}
  </details>{/if}
</section>
