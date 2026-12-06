<script lang="ts">
  import { onMount } from "svelte";
  import { rpc, friendly } from "./api";
  import { date } from "./model";
  import CommentTools from "./CommentTools.svelte";
  type Action = "edit"|"hide"|"restore"|"purge"|"dismiss";
  const labels = {pending:"접수",edit:"수정",hide:"소프트 삭제",restore:"복구",purge:"영구 삭제",dismiss:"기각"};
  type Item = {cid:number; nickname:string|null; body:string|null; admin_hidden:boolean|null; pending:boolean;
    reports:{id:number; reason:string|null;status:Action|"pending";created_at:string}[];
    history:{action:Action;actor:string|null;nickname:string|null;created_at:string;before_body:string|null;after_body:string|null;reason:string|null}[]};
  let rows:Item[] = [], error="", loading=true;
  async function load() {
    loading=true; error=""; rows=[];
    try { rows=await rpc<Item[]>("comment_moderation"); }
    catch(e){error=friendly(e);} finally{loading=false;}
  }
  onMount(load);
</script>
<h3>댓글 신고 및 처리 이력</h3>
{#if error}<p role="alert">{error} <button on:click={load}>다시 불러오기</button></p>
{:else if loading}<p role="status">불러오는 중…</p>
{:else}{#each rows as row (row.cid)}
  <article class="moderation-record">
    <h4>댓글 #{row.cid} · {row.pending?"처리 대기":"처리 완료"}</h4>
    {#if row.nickname}<p>{row.nickname}</p>{/if}
    <p class="body">{row.body ?? (row.admin_hidden?"관리자에 의해 삭제된 댓글입니다.":"삭제된 댓글입니다.")}</p>
    {#each row.reports as report}<p>신고 · {date(report.created_at)} · {labels[report.status]}{report.reason ? " · "+report.reason : ""}</p>{/each}
    {#if row.admin_hidden!==null}<CommentTools cid={row.cid} body={row.body} hidden={row.admin_hidden} pending={row.pending} on:changed={load}/>{/if}
    {#if row.history.length}<details><summary>처리 이력 ({row.history.length})</summary>
      {#each row.history as entry}<section><strong>{labels[entry.action]}</strong> · {date(entry.created_at)} · {entry.nickname ?? (entry.actor ? "관리자" : "탈퇴한 사용자")}{#if entry.actor} ({entry.actor}){/if}
        {#if entry.before_body}<p class="body">원문 · {entry.before_body}</p>{/if}
        {#if entry.after_body}<p class="body">수정문 · {entry.after_body}</p>{/if}
        {#if entry.reason}<p>삭제 사유 · {entry.reason}</p>{/if}
      </section>{/each}
    </details>{/if}
  </article>
{:else}<p>댓글 신고 및 처리 이력이 없습니다.</p>{/each}{/if}
