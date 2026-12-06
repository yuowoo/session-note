<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import type { RealtimeChannel } from "@supabase/supabase-js";
  import { db, profile, rpc, friendly } from "./api";
  import { date, type Message } from "./model";
  import { toast } from "./toast";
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
  // Posts carry a category; the reader filters by it and the writer picks one before posting.
  type Category = "general" | "tip" | "info";
  const categories: { key: Category; label: string; hint: string; placeholder: string }[] = [
    { key: "general", label: "일반", hint: "감상, 잡담, 질문을 자유롭게 나눠요.", placeholder: "완주 소감이나 궁금한 점을 남겨 주세요." },
    { key: "tip", label: "개변 공유", hint: "개변이나 진행 팁, 하우스룰을 나눠 주세요. 오래돼도 목록에 계속 남아요.", placeholder: "예: 2장 추격전을 짧게 줄여서 진행했어요." },
    { key: "info", label: "정보", hint: "배포글, 보조 자료, 관련 링크를 모아요. 오래돼도 목록에 계속 남아요.", placeholder: "예: 배포 페이지 https://…" },
  ];
  const labelOf = (c: Category | undefined) => categories.find(x => x.key === (c ?? "general"))!.label;
  let category: Category = "general", filter: Category | "" = "";
  $: picked = categories.find(c => c.key === category)!;
  // Search is folded behind an icon so its box is not mistaken for the composer.
  let query = "";
  let term = "";
  let searching = false, searchInput: HTMLInputElement;
  $: if (query === "") term = "";
  function search() {
    term = query.trim().normalize("NFC").toLowerCase();
  }
  async function openSearch() {
    if (searching) { closeSearch(); return; }
    searching = true;
    await tick();
    searchInput?.focus();
  }
  function closeSearch() { searching = false; query = ""; term = ""; }
  $: scope = filter ? labelOf(filter) : "전체";
  $: shown = (rows ?? []).filter(m =>
    (!filter || (m.category ?? "general") === filter) &&
    (!term || m.body.normalize("NFC").toLowerCase().includes(term))
  );
  $: counts = Object.fromEntries(categories.map(c => [c.key, (rows ?? []).filter(m => (m.category ?? "general") === c.key).length]));
  // Plain-text bodies; http(s) addresses become links that open in a new tab.
  function pieces(text: string) {
    return text.split(/(https?:\/\/[^\s<>"']+)/g).map((part, i) => ({ text: part, link: i % 2 === 1 }));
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
      있습니다. 해당 시나리오를 완주한 PL 또는 GM입니까?
    </p>
    <small
      >완주 여부는 자기 신고 방식이며 실제 완주를 증명하지 않습니다. 동의 기록은
      시나리오별로 저장합니다.</small
    ><button
      class="primary fit"
      disabled={busy}
      on:click={() => run(async () => { await rpc("room_join", { s: sid, agree: true }); toast("완주자 커뮤니티에 들어왔어요."); })}
      >완주했습니다 · 동의하고 입장</button
    >
  {:else}
    <form class="room-composer" on:submit|preventDefault={() =>
        run(async () => {
          await rpc("room_post", { s: sid, content: body, category_in: category });
          body = "";
          toast(picked.label + "에 등록했어요.");
          if (filter && filter !== category) filter = "";
        })}>
      <strong class="room-composer-title">글쓰기</strong>
      <div class="segmented" role="group" aria-label="말머리">
        {#each categories as c}<button type="button" aria-pressed={category === c.key} on:click={() => (category = c.key)}>{c.label}</button>{/each}
      </div>
      <small class="muted">{picked.hint}</small>
      <textarea required maxlength="2000" rows="3" aria-label="메시지" placeholder={picked.placeholder} bind:value={body}></textarea>
      <div class="room-composer-foot">
        <small class="muted">{body.length}/2,000</small>
        <button class="primary pill" disabled={busy || !body.trim()}>{picked.label}에 등록</button>
      </div>
    </form>
    <div class="room-toolbar">
      <div class="segmented" role="group" aria-label="말머리 필터">
        <button type="button" aria-pressed={filter === ""} on:click={() => (filter = "")}>전체<span class="tab-count">{rows.length}</span></button>
        {#each categories as c}<button type="button" aria-pressed={filter === c.key} on:click={() => (filter = c.key)}>{c.label}{#if counts[c.key]}<span class="tab-count">{counts[c.key]}</span>{/if}</button>{/each}
      </div>
      <span class="room-live" class:on={connected}>{connected ? "실시간" : "수동 새로고침"}</span>
      <button type="button" class="icon-button" class:active={searching || !!term} aria-label="글 검색" title="글 검색"
        aria-expanded={searching} aria-controls="room-search" on:click={openSearch}><Icon name="search" size={17} /></button>
      <button type="button" class="icon-button" aria-label="새로고침" title="새로고침" disabled={busy} on:click={() => run(async () => {})}><Icon name="refresh" size={17} /></button>
    </div>
    {#if searching}<form class="room-search" id="room-search" role="search" aria-label="커뮤니티 글 검색" on:submit|preventDefault={search}>
      <div class="room-search-field">
        <button class="room-search-submit" type="submit" aria-label="검색" title="검색"><Icon name="search" size={17} /></button>
        <input type="search" enterkeyhint="search" aria-label={scope + " 탭 글 내용 검색"} placeholder={scope + "에서 검색"}
          bind:this={searchInput} bind:value={query} on:keydown={e => { if (e.key === "Escape") closeSearch(); }} />
        {#if query.trim()}
          <button class="room-search-go" type="submit" aria-label="입력한 검색어로 검색" title="검색하기"><Icon name="arrowRight" size={18} /></button>
        {/if}
        <button class="room-search-close" type="button" aria-label="검색 닫기" title="검색 닫기" on:click={closeSearch}>×</button>
      </div>
    </form>{/if}
    <small class="muted" role="status">{term ? scope + " · 검색 결과 " + shown.length + "개" : ""}</small>
    <div class="room-list">
    {#each shown as m (m.id)}<article class="room-post">
        <div class="room-byline">
          <b>{m.nickname}</b>
          <span class="room-chip" data-category={m.category ?? "general"}>{labelOf(m.category)}</span>
          <small class="muted">{date(m.created_at)}</small>
          <span class="room-post-tools">
            {#if m.owned}<button type="button" class="textbutton" disabled={busy}
                on:click={() => { if (confirm("메시지를 삭제할까요?")) run(async () => { await rpc("room_delete", { m: m.id }); toast("메시지를 삭제했어요."); }); }}>삭제</button>
            {:else}<button type="button" class="textbutton" on:click={() => (reportId = reportId === m.id ? 0 : m.id)}>신고</button>{/if}
          </span>
        </div>
        <p class="body">{#each pieces(m.body) as p}{#if p.link}<a href={p.text} target="_blank" rel="noopener noreferrer nofollow">{p.text}</a>{:else}{p.text}{/if}{/each}</p>
        {#if reportId === m.id}<form class="room-report"
            on:submit|preventDefault={() =>
              run(async () => {
                await rpc("report_item", { m: m.id, r: null, reason_in: reason });
                reportId = 0;
                reason = "";
                toast("신고가 접수됐어요.");
              })}>
            <input required maxlength="500" aria-label="신고 사유" placeholder="신고 사유" bind:value={reason} />
            <button disabled={busy}>신고 접수</button>
            <button type="button" class="textbutton" on:click={() => (reportId = 0)}>취소</button>
          </form>{/if}
      </article>{:else}<p class="empty">{term ? "검색어와 일치하는 글이 없어요." : filter ? labelOf(filter) + " 글이 아직 없어요." : "첫 메시지를 남겨 주세요."}</p>{/each}
    </div>
    <small class="muted">일반 글은 최근 100개까지 보여요. 개변 공유·정보 글은 지울 때까지 남아요.</small>
  {/if}
  {#if err}<p role="alert">{err}</p>{/if}
</section>
