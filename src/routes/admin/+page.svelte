<script lang="ts">
  import { structures, parties, distributionUrl } from "$lib/scenario-search";
  import Cover from "$lib/Cover.svelte";
  import TagManager from "$lib/TagManager.svelte";
  import {tick} from "svelte";
  import ContentManager from "$lib/ContentManager.svelte";
  import ReportInbox from "$lib/ReportInbox.svelte";
  import InquiryInbox from "$lib/InquiryInbox.svelte";
  import { toast } from "$lib/toast";
  let inquiries:InquiryInbox, inquiryCount = 0;
  let manager:ContentManager, inbox:ReportInbox, selectedCard:Card|undefined,scenarioForm:HTMLFormElement;
  import { cards, profile, rpc, refreshCards, friendly } from "$lib/api";
  import type { Card } from "$lib/model";
  type Item = { id: number; label: string; approved: boolean; kind: string };
  // One task at a time: the page opens on reports when any wait, otherwise on the scenario form.
  const tabs = ["신고", "제보", "시나리오", "콘텐츠", "키워드"] as const;
  type Tab = typeof tabs[number];
  let tab: Tab = "시나리오", tabChosen = false, reportCount = 0;
  function show(t: Tab) {
    tab = t; tabChosen = true;
    if (t === "콘텐츠") void manager?.refresh();
    if (t === "신고") void inbox?.load();
    if (t === "제보") void inquiries?.load();
  }
  let s = 0,
    title = "",
    system = "CoC 7판",
    writer = "",
    translation = "",
    catchphrase = "",
    links: {name:string;url:string}[] = [],
    players = 4,
    minPlayers = 4,
    oneOn = false,
    multiOn = true,
    multiMin = 4,
    multiMax = 4,
    voice_min: number | undefined,
    voice_max: number | undefined,
    text_min: number | undefined,
    text_max: number | undefined,
    modes: string[] = [],
    selectedTags: string[] = [],
    intro = "",
    art = 0,
    tags = "",
    err = "",
    busy = false,
    keywordErr = "",
    pending: Item[] = [],
    approved: Item[] = [],
    targets: Record<number, number> = {};
  let coverPreview = "", removeCover = false, reading = false, generation = 0;
  let fileInput: HTMLInputElement;
  import { prepareCover } from "$lib/cover";
  async function pickCover(file?: File) {
    if (!file) return;
    const request = ++generation;
    reading = true;
    err = "";
    try {
      const url = await prepareCover(file);
      if (request === generation) { coverPreview = url; removeCover = false; }
    } catch (e) {
      if (request === generation) { err = friendly(e); fileInput.value = ""; }
    } finally { if (request === generation) reading = false; }
  }
  $: currentCard = selectedCard ?? $cards.find(c => c.id === s);
  // One range is stored (A): with 1인 on the stored minimum is 1, so 다인 always starts at 2PL.
  $: if (oneOn && multiMin !== 2) multiMin = 2;
  $: minPlayers = oneOn ? 1 : multiMin;
  $: players = multiOn ? Math.max(multiMax, multiMin) : 1;
  $: partySummary = [
    ...(oneOn ? (modes.length ? parties.filter(([k]) => modes.includes(k)).map(([, l]) => l.split(" ")[0]) : ["1PL"]) : []),
    ...(multiOn ? [(multiMin === multiMax ? multiMin : multiMin + "~" + multiMax) + "PL"] : []),
  ].join(" · ");
  function select(c?: Card) {
    selectedCard=c;
    err = "";
    generation++;
    reading = false;
    coverPreview = "";
    removeCover = false;
    if (fileInput) fileInput.value = "";
    s = c?.id ?? 0;
    title = c?.title ?? "";
    system = c?.system_name ?? "CoC 7판";
    writer = c?.writer ?? "";
    translation = c?.translation ?? "";
    catchphrase = c?.catchphrase ?? "";
    links = (c?.links ?? []).map(link => ({...link}));
    const max = c?.players ?? 4, min = c?.pl_min ?? max;
    oneOn = min === 1;
    multiOn = max >= 2;
    multiMin = Math.max(2, min);
    multiMax = Math.max(2, max);
    voice_min = c?.voice_min ?? undefined;
    voice_max = c?.voice_max ?? undefined;
    text_min = c?.text_min ?? undefined;
    text_max = c?.text_max ?? undefined;
    modes = [...(c?.one_modes ?? [])];
    selectedTags = c?.tags.filter(t => structures.includes(t)) ?? [];
    intro = c?.intro ?? "";
    art = c?.art ?? 0;
    tags = c?.tags.filter(t => !structures.includes(t)).join(", ") ?? "";
  }
  async function load() {
    const m = await rpc<{ tags: Item[] }>("moderation");
    pending = m.tags.filter((t) => !t.approved);
    approved = m.tags.filter((t) => t.approved);
  }
  async function runKeyword(fn: () => Promise<unknown>) {
    busy = true;
    keywordErr = "";
    try {
      await fn();
      await load();
    } catch (e) {
      keywordErr = friendly(e);
    } finally {
      busy = false;
    }
  }
  $: if ($profile?.admin) runKeyword(async () => {});
  // Hidden scenarios are not in the public catalog, so the picker searches the admin content list.
  let pickQuery = "", pickRows: { id: number; label: string; hidden: boolean }[] | null = null, pickErr = "";
  async function searchScenarios() {
    pickErr = "";
    try {
      const rows = await rpc<{ id: number; label: string; hidden: boolean }[]>("admin_content_list",
        { kind_in: "scenario", query_in: pickQuery.trim(), before_id: null });
      pickRows = rows.slice(0, 30);
    } catch (e) { pickErr = friendly(e); }
  }
  async function pick(id: number) {
    pickErr = "";
    try {
      const card = $cards.find(c => c.id === id)
        ?? (await rpc<{ card?: Card }>("admin_content_detail", { kind_in: "scenario", item: id })).card;
      if (!card) throw Error("시나리오를 불러오지 못했어요.");
      select(card);
      pickRows = null;
      pickQuery = "";
    } catch (e) { pickErr = friendly(e); }
  }
  $: editingHidden = s !== 0 && !$cards.some(c => c.id === s);
  async function saveScenario() {
    if (busy) return;
    busy = true; err = "";
    try {
      if (!oneOn && !multiOn) throw Error("플레이 인원에서 1인 또는 다인 중 하나 이상을 골라 주세요.");
      const saved = await rpc<number>("save_scenario_info", {
        pl_min_in: minPlayers,
        one_modes_in: minPlayers === 1 ? modes : [],
        voice_min_in: voice_min ?? null,
        voice_max_in: voice_max ?? null,
        text_min_in: text_min ?? null,
        text_max_in: text_max ?? null,
        image_in: coverPreview ? coverPreview.split(",")[1] : removeCover ? "" : null,
        s: s || null,
        name_in: title,
        system_in: system,
        writer_in: writer.trim() || null,
        translation_in: translation,
        catchphrase_in: catchphrase,
        links_in: links.map(link => ({ name: link.name.trim(), url: distributionUrl(link.url) })),
        players_in: players,
        intro_in: intro,
        art_in: art,
        tags_in: [...selectedTags, ...tags.split(",").map(t=>t.trim()).filter(t=>!structures.includes(t))],
      });
      await refreshCards();
      await pick(saved);
      toast("시나리오를 저장했어요.");
    } catch (e) {
      err = friendly(e);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><meta name="robots" content="noindex,nofollow" /></svelte:head>
<div class="sectionhead pagehead">
  <div>
    <div class="kicker">ARCHIVE ADMIN</div>
    <h1>아카이브 관리</h1>
  </div>
</div>
{#if !$profile?.admin}<p>관리자 로그인이 필요합니다.</p>{:else}
  <div class="page-tabs"><div class="segmented" role="group" aria-label="관리 영역">
    {#each tabs as t}<button type="button" aria-pressed={tab === t} on:click={() => show(t)}>{t}{#if t === "신고" && reportCount}<span class="tab-badge">{reportCount}</span>{:else if t === "제보" && inquiryCount}<span class="tab-badge">{inquiryCount}</span>{/if}</button>{/each}
  </div></div>

  <div hidden={tab !== "신고"}>
    <ReportInbox bind:this={inbox}
      on:count={e => { reportCount = e.detail; if (!tabChosen && e.detail) tab = "신고"; }}
      on:changed={() => refreshCards()} />
  </div>

  <div hidden={tab !== "제보"}>
    <InquiryInbox bind:this={inquiries} on:count={e => (inquiryCount = e.detail)} />
  </div>

  <div hidden={tab !== "시나리오"}>
    <section class="panel stack scenario-picker">
      <div class="picker-bar">
        <form class="picker-search" on:submit|preventDefault={searchScenarios}>
          <input type="search" aria-label="시나리오 검색" placeholder="제목 또는 번호 · 비워 두면 최근 시나리오" bind:value={pickQuery} />
          <button>검색</button>
        </form>
        <button type="button" class="primary pill" on:click={() => { select(); pickRows = null; }}>+ 새 시나리오</button>
      </div>
      {#if pickErr}<p role="alert">{pickErr}</p>{/if}
      {#if pickRows}<div class="picker-results">
        {#each pickRows as row (row.id)}<button type="button" on:click={() => pick(row.id)}>
          <small>#{row.id}{row.hidden ? " · 숨김" : ""}</small>{row.label}</button>
        {:else}<p class="muted">찾는 시나리오가 없어요.</p>{/each}
      </div>{/if}
    </section>

    <form bind:this={scenarioForm} class="panel stack scenario-form" on:submit|preventDefault={saveScenario}>
      <h2>{s ? "시나리오 수정" : "새 시나리오 등록"}{#if s}<small class="editing-target">#{s}{editingHidden ? " · 숨김" : ""}</small>{/if}</h2>

      <fieldset class="form-group"><legend>기본 정보</legend>
        <div class="formgrid">
          <label>원어 제목<input required maxlength="100" bind:value={title} /></label>
          <label>번역명 (선택)<input bind:value={translation} /></label>
          <label>시스템<input required maxlength="60" bind:value={system} /></label>
          <label>라이터<input maxlength="120" bind:value={writer} /></label>
        </div>
      </fieldset>

      <fieldset class="form-group"><legend>소개</legend>
        <label>한 줄 캐치프레이즈 (선택)<input bind:value={catchphrase} /></label>
        <label>공개 개요<textarea maxlength="700" bind:value={intro}></textarea></label>
        <fieldset><legend>시나리오 분류</legend><div class="pills">
          {#each structures as t}<label class="tagcheck"><input type="checkbox" bind:group={selectedTags} value={t}/>{t}</label>{/each}
        </div></fieldset>
        <label>장르 (쉼표로 구분)<input bind:value={tags} /></label>
        <fieldset class="link-editor"><legend>관련 링크</legend>
          {#each links as link,i}
            <div class="link-row">
              <label>링크 이름<input required bind:value={link.name} placeholder="BOOTH" /></label>
              <label>링크 URL<input required type="url" bind:value={link.url} placeholder="https://" /></label>
              <button type="button" aria-label={(link.name || (i+1)+"번째 링크")+" 삭제"} on:click={() => links=links.filter((_,j)=>j!==i)}>삭제</button>
            </div>
          {/each}
          <button type="button" class="fit" on:click={() => links=[...links,{name:"",url:""}]}>+ 링크 추가</button>
        </fieldset>
      </fieldset>

      <fieldset class="form-group"><legend>플레이 조건</legend>
        <fieldset class="party-input"><legend>플레이 인원 <small>GM 제외</small></legend>
          <div class="party-row">
            <label class="party-toggle"><input type="checkbox" bind:checked={oneOn} />1인 플레이</label>
            <div class="pills">{#each parties.slice(0,2) as [key,label]}<label class="tagcheck" class:chosen={oneOn && modes.includes(key)}>
              <input type="checkbox" bind:group={modes} value={key} disabled={!oneOn}/>{label}</label>{/each}</div>
          </div>
          <div class="party-row">
            <label class="party-toggle"><input type="checkbox" bind:checked={multiOn} />다인 플레이</label>
            <div class="party-range">
              <input type="number" aria-label="다인 최소 PL 수" min="2" max="100" required={multiOn} disabled={!multiOn || oneOn} bind:value={multiMin} />
              <span>~</span>
              <input type="number" aria-label="다인 최대 PL 수" min={multiMin} max="100" required={multiOn} disabled={!multiOn} bind:value={multiMax} />
              <span>PL</span>
            </div>
          </div>
          {#if oneOn && multiOn}<small>1인과 다인을 함께 고르면 다인은 2PL부터 가능한 것으로 저장돼요.</small>{/if}
          {#if oneOn && !modes.length}<small>솔로·타이만 중 확인된 구성만 고르세요. 비워 두면 1인 구성은 미분류로 저장돼요.</small>{/if}
          <p class="party-summary">{partySummary ? "저장될 인원: " + partySummary : "1인 또는 다인 중 하나 이상을 골라 주세요."}</p>
        </fieldset>
        <fieldset class="party-input"><legend>예상 시간 <small>비워 두면 미확인</small></legend>
          <div class="party-row">
            <span class="party-toggle">보이스</span>
            <div class="party-range">
              <input type="number" aria-label="보이스 세션 최소 시간" min="0.1" step="any" max="1000" placeholder="미확인" bind:value={voice_min} />
              <span>~</span>
              <input type="number" aria-label="보이스 세션 최대 시간" min={voice_min ?? 0.1} step="any" max="1000" placeholder="미확인" bind:value={voice_max} />
              <span>시간</span>
            </div>
          </div>
          <div class="party-row">
            <span class="party-toggle">텍스트</span>
            <div class="party-range">
              <input type="number" aria-label="텍스트 세션 최소 시간" min="0.1" step="any" max="1000" placeholder="미확인" bind:value={text_min} />
              <span>~</span>
              <input type="number" aria-label="텍스트 세션 최대 시간" min={text_min ?? 0.1} step="any" max="1000" placeholder="미확인" bind:value={text_max} />
              <span>시간</span>
            </div>
          </div>
        </fieldset>
      </fieldset>

      <fieldset class="form-group"><legend>표지</legend>
        <div class="cover-editor">
          <div class="cover-preview">
            {#if coverPreview}<img src={coverPreview} alt="선택한 대표 이미지" />
            {:else if currentCard?.cover_revision && !removeCover}<Cover card={currentCard} alt="현재 대표 이미지" />
            {:else}<img src={"/art/" + art + ".webp"} alt="기본 표지 미리보기" />{/if}
          </div>
          <div class="stack">
            <label>대표 이미지 등록
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
                bind:this={fileInput} on:change={e => pickCover(e.currentTarget.files?.[0])} />
              <small>JPG, PNG, WebP · 최대 10MB</small>
            </label>
            <label>기본 표지<select bind:value={art}>{#each ["등대", "우편국", "이끼 숲", "천문대", "유리 바다", "낙엽 역"] as t, i}<option value={i}>{t}</option>{/each}</select></label>
            {#if coverPreview || (currentCard?.cover_revision && !removeCover)}
              <button type="button" class="fit" disabled={busy || reading} on:click={() => {
                coverPreview = ""; removeCover = true; fileInput.value = "";
              }}>기본 표지로 되돌리기</button>
            {/if}
          </div>
        </div>
      </fieldset>

      <div class="save-bar">
        <span class="save-status">{#if err}<span role="alert">{err}</span>{/if}</span>
        <button class="primary pill" disabled={busy || reading}>{reading ? "이미지 처리 중…" : busy ? "저장 중…" : "저장"}</button>
      </div>
    </form>
  </div>

  <div hidden={tab !== "콘텐츠"}>
    <ContentManager bind:this={manager}
      on:scenario={async e => { select(e.detail); show("시나리오"); await tick(); scenarioForm.scrollIntoView(); scenarioForm.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true }); }}
      on:changed={() => { inbox?.load(); refreshCards(); }} />
  </div>

  <div hidden={tab !== "키워드"}>
    {#key approved}<TagManager shared on:changed={() => runKeyword(async () => {})} />{/key}
    {#if pending.length}<section class="panel stack">
      <h2>키워드 제안 검토</h2>
      <p class="muted">새 제안은 더 이상 받지 않아요. 남은 제안만 정리해 주세요.</p>
      {#each pending as k}<article class="entry">
          <b>{k.label}</b>
          <div class="actions">
            {#each ["approve", "reject"] as action}<button disabled={busy}
                on:click={() => runKeyword(async () => { await rpc("resolve_keyword", { k: k.id, decision: action }); toast(action === "approve" ? "키워드 제안을 승인했어요." : "키워드 제안을 반려했어요."); })}>{action === "approve" ? "승인" : "반려"}</button>{/each}
          </div>
          <label>유사한 기존 키워드<select bind:value={targets[k.id]}><option value={undefined}>선택</option>{#each approved as t}<option value={t.id}>{t.label}</option>{/each}</select></label>
          <button disabled={busy || !targets[k.id]}
            on:click={() => runKeyword(async () => { await rpc("resolve_keyword", { k: k.id, decision: "merge", target: targets[k.id] }); toast("중복 제안을 정리했어요."); })}>중복 제안 정리</button>
        </article>{/each}
      {#if keywordErr}<p role="alert">{keywordErr}</p>{/if}
    </section>{:else if keywordErr}<p role="alert">{keywordErr}</p>{/if}
  </div>
{/if}
