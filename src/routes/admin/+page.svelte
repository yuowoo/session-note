<script lang="ts">
  import { structures, parties, distributionUrl } from "$lib/scenario-search";
  import Cover from "$lib/Cover.svelte";
  import TagManager from "$lib/TagManager.svelte";
  import {tick} from "svelte";
  import ContentManager from "$lib/ContentManager.svelte";
  let manager:ContentManager, selectedCard:Card|undefined,scenarioForm:HTMLFormElement;
  let inboxVersion=0;
  async function openReported(kind:"message"|"review",id:number){
    await manager.openItem(kind,id); document.getElementById("content-manager")?.scrollIntoView();
  }
  import CommentInbox from "$lib/CommentInbox.svelte";
  import { cards, profile, rpc, refreshCards, friendly } from "$lib/api";
  import type { Card } from "$lib/model";
  type Item = { id: number; label: string; approved: boolean; kind: string };
  type Report = {
    id: number;
    rid: number | null;
    mid: number | null;
    reason: string;
  };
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
    msg = "",
    busy = false,
    pending: Item[] = [],
    approved: Item[] = [],
    reports: Report[] = [],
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
    const m = await rpc<{ tags: Item[]; reports: Report[] }>("moderation");
    pending = m.tags.filter((t) => !t.approved);
    approved = m.tags.filter((t) => t.approved);
    reports = m.reports;
  }
  async function run(fn: () => Promise<unknown>) {
    busy = true;
    err = "";
    try {
      await fn();
      await load();
    } catch (e) {
      err = friendly(e);
    } finally {
      busy = false;
    }
  }
  $: if ($profile?.admin) run(async () => {});
</script>

<svelte:head><meta name="robots" content="noindex,nofollow" /></svelte:head>
<div class="sectionhead pagehead">
  <div>
    <div class="kicker">ARCHIVE ADMIN</div>
    <h1>아카이브 관리</h1>
  </div>
</div>
{#if !$profile?.admin}<p>관리자 로그인이 필요합니다.</p>{:else}
  <ContentManager bind:this={manager} on:scenario={async e=>{select(e.detail);await tick();scenarioForm.scrollIntoView();scenarioForm.querySelector<HTMLInputElement>('input')?.focus({preventScroll:true});}}
    on:changed={()=>{inboxVersion++;run(refreshCards);}}/>
  <form bind:this={scenarioForm}
    class="panel stack"
    on:submit|preventDefault={() =>
      run(async () => {
        if (!oneOn && !multiOn) throw Error("플레이 인원에서 1인 또는 다인 중 하나 이상을 골라 주세요.");
        const saved=await rpc<number>("save_scenario_info", {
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
        msg = "시나리오를 저장했어요.";
        await manager.openItem("scenario",saved);
        select();
      })}
  >
    <h2>시나리오 등록 · 수정</h2>
    <label
      >대상<select
        value={s}
        on:change={(e) =>
          select($cards.find((c) => c.id === +e.currentTarget.value))}
        ><option value={0}>신규 등록</option>{#if selectedCard && !$cards.some(c=>c.id===selectedCard?.id)}<option value={selectedCard.id}>{selectedCard.title} · 숨김</option>{/if}{#each $cards as c}<option
            value={c.id}>{c.title}</option
          >{/each}</select
      ></label
    ><label>원어 제목<input required maxlength="100" bind:value={title} /></label>
    <label>번역명 (선택)<input bind:value={translation} /></label>
    <label>한 줄 캐치프레이즈 (선택)<input bind:value={catchphrase} /></label>
    <div class="formgrid">
      <label>시스템<input required maxlength="60" bind:value={system} /></label
      ><label>라이터<input maxlength="120" bind:value={writer} /></label
      >      <label>보이스 세션 예상 시간 · 최소<input type="number" min="0.1" step="any" max="1000" placeholder="미확인" bind:value={voice_min} /></label>
      <label>보이스 세션 예상 시간 · 최대<input type="number" min="{voice_min ?? 0.1}" step="any" max="1000" placeholder="미확인" bind:value={voice_max} /></label>
      <label>텍스트 세션 예상 시간 · 최소<input type="number" min="0.1" step="any" max="1000" placeholder="미확인" bind:value={text_min} /></label>
      <label>텍스트 세션 예상 시간 · 최대<input type="number" min="{text_min ?? 0.1}" step="any" max="1000" placeholder="미확인" bind:value={text_max} /></label>
    </div>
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
    <fieldset><legend>시나리오 분류</legend><div class="pills">
      {#each structures as t}<label class="tagcheck"><input type="checkbox" bind:group={selectedTags} value={t}/>{t}</label>{/each}
    </div></fieldset>
    <label
      >공개 개요<textarea maxlength="700" bind:value={intro}
      ></textarea></label
    ><label>장르 (쉼표로 구분)<input bind:value={tags} /></label><label
      >기본 표지<select bind:value={art}
        >{#each ["등대", "우편국", "이끼 숲", "천문대", "유리 바다", "낙엽 역"] as t, i}<option
            value={i}>{t}</option
          >{/each}</select
      ></label
    >
    <fieldset class="link-editor"><legend>관련 링크</legend>
      {#each links as link,i}
        <div class="link-row">
          <label>링크 이름<input required bind:value={link.name} placeholder="BOOTH" /></label>
          <label>링크 URL<input required type="url" bind:value={link.url} placeholder="https://" /></label>
          <button type="button" aria-label={(link.name || (i+1)+"번째 링크")+" 삭제"} on:click={() => links=links.filter((_,j)=>j!==i)}>삭제</button>
        </div>
      {/each}
      <button type="button" on:click={() => links=[...links,{name:"",url:""}]}>+ 링크 추가</button>
    </fieldset>
    <label>대표 이미지 등록
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
        bind:this={fileInput} on:change={e => pickCover(e.currentTarget.files?.[0])} />
      <small>JPG, PNG, WebP · 최대 10MB</small>
    </label>
    <div class="cover-preview">
      {#if coverPreview}<img src={coverPreview} alt="선택한 대표 이미지" />
      {:else if currentCard?.cover_revision && !removeCover}<Cover card={currentCard} alt="현재 대표 이미지" />
      {:else}<img src={"/art/" + art + ".webp"} alt="기본 표지 미리보기" />{/if}
    </div>
    {#if coverPreview || (currentCard?.cover_revision && !removeCover)}
      <button type="button" class="fit" disabled={busy || reading} on:click={() => {
        coverPreview = ""; removeCover = true; fileInput.value = "";
      }}>기본 표지로 되돌리기</button>
    {/if}
    <button class="primary fit" disabled={busy || reading}>{reading ? "이미지 처리 중…" : "저장"}</button>

  </form>
  {#key approved}<TagManager shared on:changed={() => run(async () => {})} />{/key}
  <section class="panel">
    <h2>키워드 제안 검토</h2>
    {#each pending as k}<article class="entry">
        <b>{k.label}</b>
        <div class="actions">
          {#each ["approve", "reject"] as action}<button
              disabled={busy}
              on:click={() =>
                run(() =>
                  rpc("resolve_keyword", { k: k.id, decision: action }),
                )}>{action === "approve" ? "승인" : "반려"}</button
            >{/each}
        </div>
        <label
          >유사한 기존 키워드<select bind:value={targets[k.id]}
            ><option value={undefined}>선택</option>{#each approved as t}<option
                value={t.id}>{t.label}</option
              >{/each}</select
          ></label
        ><button
          disabled={busy || !targets[k.id]}
          on:click={() =>
            run(() =>
              rpc("resolve_keyword", {
                k: k.id,
                decision: "merge",
                target: targets[k.id],
              }),
            )}>중복 제안 정리</button
        >
      </article>{:else}<p>검토 대기 중인 제안이 없습니다.</p>{/each}
  </section>
  <section class="panel">
    <h2>신고 접수함</h2>
    {#each [...new Set(reports.map(r=>r.rid).filter((id): id is number=>id!==null))] as rid (rid)}
      <article class="moderation-record"><strong>리뷰 #{rid}</strong>
        {#each reports.filter(r=>r.rid===rid) as report}<p>신고 사유 · {report.reason}</p>{/each}
        <button on:click={()=>openReported("review",rid)}>리뷰 관리</button>
      </article>
    {/each}
    {#each reports.filter(r=>r.mid!==null) as r}<p>메시지 #{r.mid} · {r.reason} <button on:click={()=>openReported("message",Number(r.mid))}>관리</button></p>{/each}
    {#if !reports.length}<p>리뷰·메시지 신고가 없습니다.</p>{/if}
    {#key inboxVersion}<CommentInbox/>{/key}
  </section>{/if}
{#if err}<p role="alert">{err}</p>{/if}{#if msg}<p role="status">{msg}</p>{/if}
