<script lang="ts">
  import { onDestroy } from "svelte";
  import type { RealtimeChannel } from "@supabase/supabase-js";
  import { db, profile, rpc, friendly } from "./api";
  import { date, type Message } from "./model";
  import Icon from "./Icon.svelte";
  export let sid: number;
  let rows: Message[] | null = null,
    err = "",
    body = "",
    busy = false,
    loaded = false,
    reportId = 0,
    reason = "";
  let channel: RealtimeChannel | null = null,
    alive = true,
    connected = false,
    seq = 0;
  onDestroy(() => {
    alive = false;
    if (channel && db) void db.removeChannel(channel);
  });
  async function read() {
    const version = ++seq;
    const result = await rpc<Message[] | null>("room_read", { s: sid });
    if (!alive || version !== seq) return;
    rows = result;
    loaded = true;
    if (result !== null && db && !channel) {
      await db.realtime.setAuth();
      if (!alive || channel) return;
      channel = db
        .channel("afterroll-room-" + sid, { config: { private: true } })
        .on("broadcast", { event: "changed" }, () => {
          read().catch((e) => (err = friendly(e)));
        })
        .subscribe((status) => (connected = status === "SUBSCRIBED"));
    }
  }
  async function run(fn: () => Promise<unknown>) {
    busy = true;
    err = "";
    try {
      await fn();
      await read();
    } catch (e) {
      err = friendly(e);
    } finally {
      busy = false;
    }
  }
  $: if ($profile) run(async () => {});
  else {
    rows = null;
    loaded = false;
  }
</script>

<svelte:head
  ><meta name="robots" content="noindex,nofollow,noarchive" /></svelte:head
>
<section class="panel stack">
  <div class="kicker"><Icon name="lock" /> 완주자 전용</div>
  <h2>완주자 커뮤니티</h2>
  {#if !$profile}<p>로그인한 회원만 시나리오별 토론에 참여할 수 있어요.</p>
    <a class="button primary fit" href={"#/login?to=" + sid}>회원 로그인</a>
  {:else if !loaded}<p role="status">
      {err ? "입장 상태를 확인하지 못했어요." : "입장 상태 확인 중…"}
    </p>
    <button on:click={() => run(async () => {})}>다시 확인</button>
  {:else if rows === null}<p>
      이 공간에는 해당 시나리오의 결말, 비밀 HO 및 주요 스포일러가 포함될 수
      있습니다. 해당 시나리오를 완주한 PL 또는 진행을 완료한 KP입니까?
    </p>
    <small
      >완주 여부는 자기 신고 방식이며 실제 완주를 증명하지 않습니다. 동의 기록은
      시나리오별로 저장합니다.</small
    ><button
      class="primary fit"
      disabled={busy}
      on:click={() => run(() => rpc("room_join", { s: sid, agree: true }))}
      >완주했습니다 · 동의하고 입장</button
    >
  {:else}<form
      class="stack"
      on:submit|preventDefault={() =>
        run(async () => {
          await rpc("room_post", { s: sid, content: body });
          body = "";
        })}
    >
      <label
        >메시지<textarea required maxlength="2000" rows="3" bind:value={body}
        ></textarea></label
      ><button class="primary fit" disabled={busy}>메시지 등록</button>
    </form>
    <div class="actions">
      <small
        >최근 메시지 100개 · {connected
          ? "실시간 연결됨"
          : "수동 새로고침 가능"}</small
      ><button disabled={busy} on:click={() => run(async () => {})}
        >새로고침</button
      >
    </div>
    {#each rows as m}<article class="entry">
        <b>{m.nickname}</b> <small>{date(m.created_at)}</small>
        <p class="body">{m.body}</p>
        {#if m.owned}<button
            disabled={busy}
            on:click={() => {
              if (confirm("메시지를 삭제할까요?"))
                run(() => rpc("room_delete", { m: m.id }));
            }}>삭제</button
          >{:else}<button on:click={() => (reportId = m.id)}>신고</button>{/if}
        {#if reportId === m.id}<form
            on:submit|preventDefault={() =>
              run(async () => {
                await rpc("report_item", {
                  m: m.id,
                  r: null,
                  reason_in: reason,
                });
                reportId = 0;
                reason = "";
              })}
          >
            <label
              >신고 사유<input
                required
                maxlength="500"
                bind:value={reason}
              /></label
            ><button disabled={busy}>신고 접수</button>
          </form>{/if}
      </article>{:else}<p class="empty">첫 메시지를 남겨 주세요.</p>{/each}{/if}
  {#if err}<p role="alert">{err}</p>{/if}
</section>
