<script lang="ts">
  import Skeleton from "./Skeleton.svelte";
  import ScenarioBadges from "$lib/ScenarioBadges.svelte";
  import { toast } from "$lib/toast";
  import ScenarioTags from "$lib/ScenarioTags.svelte";

  import ScenarioIntro from "./ScenarioIntro.svelte";
  import ReviewOptions from "./ReviewOptions.svelte";
  import ContentDetail from "./ContentDetail.svelte";
  // Admin moderation opened from a review's "···" menu, shown in place under that review.
  let adminAct: { id: number; action: "edit" | "hide" | "purge" } | null = null;
  import ReviewActivity from "./ReviewActivity.svelte";
  import ScenarioLike from "./ScenarioLike.svelte";
  import ScenarioMeta from "./ScenarioMeta.svelte";
  import Cover from "$lib/Cover.svelte";
  import Stars from "$lib/Stars.svelte";
  import { onMount, tick } from "svelte";
  import {
    detail,
    reviews,
    revealReview,
    rpc,
    friendly,
    refreshCards,
    profile,
    guestCheck,
    guestRemove,
    guestDenied,
  } from "./api";
  import {
    type Detail,
    type Review,
    type SectionDraft, reviewRole,
    filterReviews,
    percent,
    date,
    openReviewKey,
  } from "./model";
  import ReviewBody from "./ReviewBody.svelte";
  import { loadEditor } from "./editor-loader";
  let editSections:SectionDraft[]=[];
  import ReviewForm from "./ReviewForm.svelte";
  import Room from "./Room.svelte";
  import Icon from "./Icon.svelte";
  export let sid: number;
  let data: Detail,
    rows: Review[] = [],
    err = "",
    tab = "공개 리뷰",
    role = "",
    sort = "new",
    selected: number[] = [],
    all = false,
    showAll = false,
    focusComment: { review: number; comment: number } | null = null,
    fit = 5,
    filtersOpen = false,
    writing = false,
    edit: Review | null = null,
    expanded: Record<number, { title: string; body: string;section_titles?:(string|null)[] }> = {},
    busy = false,
    guestAsk: { id: number; action: "edit" | "remove" } | null = null,
    guestPw = "",
    guestError = "",
    editPassword = "",
    formTop: HTMLDivElement;
  async function load() {
    [data, rows] = await Promise.all([detail(sid), reviews(sid)]);
    selected = selected.filter(id => data.keywords.some(k => k.id === id && k.hits > 0 && !k.personal));
    if (selected.length < 2) all = false;
  }
  async function run(fn: () => Promise<unknown>) {
    busy = true;
    err = "";
    try {
      await fn();
    } catch (e) {
      err = friendly(e);
    } finally {
      busy = false;
    }
  }
  // My Page asks to open one review: scroll to it, or open its edit form when it is the reader's own.
  async function openRequested() {
    const raw = sessionStorage.getItem(openReviewKey);
    if (!raw) return;
    sessionStorage.removeItem(openReviewKey);
    const ask = JSON.parse(raw) as { sid: number; id: number; edit: boolean; room?: boolean; comment?: number };
    if (ask.sid === sid && ask.room) { tab = "완주자 커뮤니티"; return; }
    const r = rows.find(x => x.id === ask.id);
    if (ask.sid !== sid || !r) return;
    tab = "공개 리뷰";
    resetFilters();
    if (ask.edit && r.owned) { await openForm(r); return; }
    // From a notification: open the review's comments and point at that comment (spoiler reviews stay closed until opened).
    if (ask.comment) focusComment = { review: r.id, comment: ask.comment };
    await tick();
    document.getElementById("review-" + r.id)?.scrollIntoView({ block: "start" });
  }
  onMount(() => {
    run(async () => { await load(); await openRequested(); });
  });
  function toggle(id: number) {
    selected = selected.includes(id)
      ? selected.filter((t) => t !== id)
      : [...selected, id];
    if (selected.length < 2) all = false;
  }
  /** Scrolls to a review in the public list, clearing filters that could hide it. */
  async function showReview(id: number) {
    tab = "공개 리뷰";
    resetFilters();
    await tick();
    document.getElementById("review-" + id)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function resetFilters() {
    role = "";
    selected = [];
    all = false;
  }
  async function openForm(r: Review | null = null, pw = "") {
    const record=r?.spoiler?{...r,...await revealReview(r.id)}:r;
    const parts=await Promise.all((record?.section_ids??[]).map(async(section_id,i)=>({
      title:record?.section_titles?.[i]??'',
      body:await rpc<string>("open_review_section",{section_id})
    })));
    editSections=parts;
    editPassword=pw;
    edit=record;
    writing = true;
    await tick();
    formTop?.scrollIntoView();
  }
  // The header button opens a fresh review form on the public-reviews tab and scrolls to it.
  async function writeReview() {
    tab = "공개 리뷰";
    await tick();
    if (writing && !edit) { formTop?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    await run(() => openForm());
  }
  function askGuest(id: number, action: "edit" | "remove") {
    guestAsk = { id, action };
    guestPw = "";
    guestError = "";
  }
  // false는 비밀번호 오류·글 없음(guestDenied), 요청 제한은 예외라 friendly()가 다른 문구로 바꿉니다.
  async function submitGuest(r: Review) {
    if (!guestAsk) return;
    const action = guestAsk.action, pw = guestPw;
    if (action === "remove" && !confirm("이 리뷰를 삭제할까요?")) return;
    busy = true;
    guestError = "";
    try {
      if (action === "edit") {
        if (!(await guestCheck(r.id, pw))) { guestError = guestDenied; return; }
        await openForm(r, pw);
      } else {
        if (!(await guestRemove(r.id, pw))) { guestError = guestDenied; return; }
        toast("리뷰를 삭제했어요.");
        await Promise.all([load(), refreshCards()]);
      }
      guestAsk = null;
      guestPw = "";
    } catch (e) {
      guestError = friendly(e);
    } finally {
      busy = false;
    }
  }
  /** Shows as many keyword bars as the panel's free height holds (at least five), so a tall rating panel beside it leaves no gap. */
  function fitRows(node: HTMLElement, opts: { on: boolean; count: number }) {
    const measure = () => {
      if (!opts.on) return;
      if (!getComputedStyle(node).contain.includes("size")) { fit = Math.min(5, opts.count); return; }
      const limit = node.clientHeight + 1;
      let n = 0;
      for (const child of Array.from(node.children) as HTMLElement[]) {
        if (child.offsetTop - node.offsetTop + child.offsetHeight > limit) break;
        n++;
      }
      fit = Math.max(n, Math.min(5, opts.count));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return {
      update(next: { on: boolean; count: number }) { opts = next; requestAnimationFrame(measure); },
      destroy() { observer.disconnect(); },
    };
  }
  // Stats and filters count base keywords only; personal keywords show on their review card alone.
  $: keywords = (data?.keywords ?? []).filter(k => k.hits > 0 && !k.personal)
    .sort((a,b) => b.hits - a.hits || a.label.localeCompare(b.label, "ko") || a.id - b.id);
  $: useful = keywords.some(k => k.hits < rows.length);
  $: overallVoters = rows.filter(r => r.rating != null).length;
  $: visible = filterReviews(rows, role, selected, all, sort);
</script>

<!-- Same page heading as 탐색, 마이페이지 and 관리; the link on the right goes back to the list. -->
<div class="sectionhead pagehead">
  <div>
    <div class="kicker">SCENARIO ARCHIVE</div>
    <h1>시나리오 상세</h1>
  </div>
  <a class="back-link" href="#/">← 시나리오 탐색</a>
</div>
{#if err}<p role="alert">
    {err} <button on:click={() => run(load)}>다시 불러오기</button>
  </p>{/if}
{#if data}<section class="detailhead">
    <Cover card={data.card} />
    <div>
      <ScenarioBadges rule={data.card.system_name}/>
      <div class="card-titles">
        <h1>{data.card.title}</h1> {#if data.card.translation}
        <p class="translation">{data.card.translation}</p>{/if}
      </div>
      {#if data.card.catchphrase}<p class="catchphrase">{data.card.catchphrase}</p>{/if}
      <ScenarioMeta card={data.card} detailed/>
      <ScenarioTags tags={data.card.tags}/>
      <!-- What a reader can do here, after reading everything about the scenario. -->
      <div class="detail-actions">
        <ScenarioLike {sid}/>
        <button type="button" class="primary write-review" on:pointerenter={() => loadEditor().catch(() => {})}
          on:click={writeReview}><Icon name="pen" size={16} />리뷰 남기기</button>
      </div>
    </div>
  </section>
  {#if data.card.intro.trim()}
    <section class="scenario-notes panel">
      {#key data.card.id}<ScenarioIntro intro={data.card.intro}/>{/key}
    </section>
  {/if}
  <div class="tabs">
    {#each ["공개 리뷰", "완주자 커뮤니티"] as t}<button
        class:active={tab === t}
        on:click={() => (tab = t)}
        ><Icon
          name={t === "공개 리뷰" ? "book" : "lock"}
          size={16}
        />{t}</button
      >{/each}
  </div>
  {#if tab === "완주자 커뮤니티"}<Room {sid} />{:else}
    <div class="stats">
      <section class="panel">
        <div class="kicker">RATINGS</div>
        <div class="rating-heading">
          <h2>전체 만족도</h2>
          <div class="overall-score"><Stars score={data.card.rating} aggregate/> <small>{overallVoters}명</small></div>
        </div>
        <h3 class="rating-divider">세부 평가</h3>
        {#each data.criteria as k}<div class="criterion">
            <span>{k.label}</span><b><Stars score={k.average} aggregate /></b><small
              >{k.voters}명</small
            >{#if k.description}<small class="criterion-desc">{k.description}</small>{/if}
          </div>{/each}
      </section>
      <section class="panel keyword-panel">
        <div class="kicker">KEYWORDS</div>
        <h2>키워드로 보는 후기</h2>
        {#if keywords.length}<small>전체 리뷰 중 해당 키워드를 선택한 비율 · 복수 선택</small>
        <div class="bars" class:fitting={!showAll} use:fitRows={{ on: !showAll, count: keywords.length }}>
          {#each keywords as k, i}<button
              class:chosen={selected.includes(k.id)}
              class:clipped={!showAll && i >= fit}
              tabindex={!showAll && i >= fit ? -1 : undefined}
              aria-hidden={!showAll && i >= fit ? "true" : undefined}
              aria-pressed={selected.includes(k.id)}
              on:click={() => toggle(k.id)}
              ><i
                style={"width:" + percent(k.hits, data.card.review_count) + "%"}
              ></i><span><small>{k.icon}</small> {k.label}</span><b
                >{k.hits}회 · {percent(k.hits, data.card.review_count)}%</b
              ></button
            >{/each}
        </div>
        {#if keywords.length > fit || showAll}<button class="textbutton" on:click={() => (showAll = !showAll)}
          >{showAll ? "접기" : "모든 키워드 보기"}</button
        >{/if}{:else}<p class="muted">아직 사용된 후기 키워드가 없어요.</p>{/if}
      </section>
    </div>
    <div class="sectionhead">
      <h2>플레이 리뷰 <em>{rows.length}</em></h2>
      <!-- 작성 폼의 편집기 청크를 미리 받아 둡니다. 실패해도 폼을 열 때 다시 시도합니다. -->
      <button type="button" class="primary write-review" on:pointerenter={() => loadEditor().catch(() => {})} on:focus={() => loadEditor().catch(() => {})}
        on:click={writeReview}
        ><Icon name="pen" size={16} />리뷰 남기기</button
      >
    </div>
    <div bind:this={formTop}>
      {#if writing}{#key edit?.id}<ReviewForm
            {data}
            review={edit} initialSections={editSections} guestPassword={editPassword}
            on:cancel={() => (writing = false)}
            on:saved={e =>
              run(async () => {
                const wasEdit = !!edit;
                writing = false;
                expanded = {};
                await load();
                toast(wasEdit ? "리뷰를 수정했어요." : "리뷰를 등록했어요.", e.detail ? { label: "보기", run: () => showReview(e.detail) } : undefined);
              })}
          />{/key}{/if}
    </div>
    <div class="review-controls">
      <div class="review-selects">
        <label>참여 역할<select bind:value={role}>
          <option value="">전체</option><option value="KP">GM</option><option value="PL">PL</option>
        </select></label>
        <label>정렬<select bind:value={sort}>
          <option value="new">최신순</option><option value="old">오래된순</option>
          <option value="likes">좋아요순</option><option value="comments">댓글 많은 순</option>
          <option value="rating">별점 높은 순</option><option value="low">별점 낮은 순</option>
        </select></label>
      </div>
      {#if useful || selected.length}
        <div class="review-filter-head">
          <button class="review-filter-toggle" aria-expanded={filtersOpen} aria-controls="review-keywords"
            on:click={() => filtersOpen = !filtersOpen}>후기 필터{selected.length ? ' · ' + selected.length : ''} {filtersOpen ? '▴' : '▾'}</button>
          {#if filtersOpen}
            <div class="segmented" role="group" aria-label="키워드 조건" class:idle={selected.length < 2}
              title={selected.length < 2 ? "키워드를 두 개 이상 고르면 적용돼요" : undefined}>
              <button type="button" aria-pressed={!all} on:click={() => (all = false)}>하나라도 포함</button>
              <button type="button" aria-pressed={all} on:click={() => (all = true)}>모두 포함</button>
            </div>
          {/if}
        </div>
        <div id="review-keywords" hidden={!filtersOpen}>
          <div class="pills">{#each keywords as k (k.id)}
            <button aria-pressed={selected.includes(k.id)} class:chosen={selected.includes(k.id)}
              on:click={() => toggle(k.id)}>{k.icon} {k.label} <small>{k.hits}건</small></button>
          {/each}</div>
        </div>
      {/if}
      {#if role || selected.length}
        <div class="pills">{#each keywords.filter(k => selected.includes(k.id)) as k}
          <button aria-label={k.label + ' 해제'} on:click={() => toggle(k.id)}>{k.label} ×</button>
        {/each}
          {#if selected.length >= 2}<small>{all ? "모두 포함" : "하나라도 포함"}</small>{/if}
          <button class="textbutton" on:click={resetFilters}>필터 초기화</button>
        </div>
        <small role="status">전체 {rows.length}건 중 {visible.length}건</small>
      {/if}
    </div>
    {#each visible as r (r.id)}<article class="entry review-card" id={"review-" + r.id}>
        <div class="review-byline">
          <div class="meta">
          <strong>{r.nickname}</strong>{#if r.admin_edited}<small>관리자에 의해 수정됨</small>{/if}<small
            >{reviewRole(r.role,r.ho)}{r.guest ? " · 비회원" : ""}</small
          ><time datetime={r.created_at}>{date(r.created_at)}</time>
          </div>
          {#if r.owned}<ReviewOptions {busy} admin={!!$profile?.admin} on:admin={e => (adminAct = { id: r.id, action: e.detail })}
            on:edit={() => run(() => openForm(r))}
            on:remove={() => {
              if (confirm("이 리뷰를 삭제할까요?")) run(async () => {
                await rpc("remove_review", { r: r.id });
                await Promise.all([load(), refreshCards()]);
                toast("리뷰를 삭제했어요.");
              });
            }} />
          {:else if r.guest || $profile}<ReviewOptions {busy} guest={r.guest}
            admin={!!$profile?.admin} on:admin={e => (adminAct = { id: r.id, action: e.detail })}
            reportReviewId={$profile ? r.id : null}
            on:reported={() => toast("신고가 접수됐어요.")}
            on:edit={() => askGuest(r.id, "edit")}
            on:remove={() => askGuest(r.id, "remove")} />{/if}
        </div>
        {#if adminAct?.id === r.id}<div class="admin-inline">{#key adminAct.action}<ContentDetail kind="review" id={r.id} initial={adminAct.action}
            on:cancel={() => (adminAct = null)}
            on:changed={e => run(async () => { adminAct = null; expanded = {}; await Promise.all([load(), refreshCards()]); toast(e.detail); })} />{/key}</div>{/if}
        {#if guestAsk?.id === r.id}<form class="stack" on:submit|preventDefault={() => submitGuest(r)}>
            <label>{guestAsk.action === "edit" ? "수정하려면" : "삭제하려면"} 작성할 때 정한 비밀번호를 입력해 주세요<input
                type="password" required autocomplete="current-password" bind:value={guestPw} /></label>
            {#if guestError}<p role="alert">{guestError}</p>{/if}
            <div class="actions">
              <button type="button" on:click={() => (guestAsk = null)}>취소</button>
              <button class="primary" disabled={busy}>{guestAsk.action === "edit" ? "확인" : "삭제"}</button>
            </div>
          </form>{/if}
        <!-- Scores sit in one tinted box so the review title below reads as the start of the text. -->
        <div class="review-ratings">
          <div class="overall-score"><small>전체 만족도</small> <Stars score={r.rating} /></div>
          <div class="review-subscores">
            {#each data.criteria.filter(k => r.points[k.id] != null) as k}
              <div><span>{k.label}</span><Stars score={r.points[k.id]} /></div>
            {/each}
          </div>
          {#if r.legacy_points}
            <small>이전 평가 항목</small>
            <div class="review-subscores">
              {#each Object.entries(r.legacy_points) as [label, score]}
                <div><span>{label}</span><Stars {score} /></div>
              {/each}
            </div>
          {/if}
        </div>
        {#if r.spoiler && !expanded[r.id]}
          <button id={"spoiler-toggle-"+r.id} class="spoiler-cover" aria-expanded="false" disabled={busy}
            on:click={() => run(async () => {
              const revealed = await revealReview(r.id);
              expanded = { ...expanded, [r.id]: revealed };
              await tick();
              document.getElementById("spoiler-toggle-"+r.id)?.focus({preventScroll:true});
            })}><Icon name="lock" size={16} />스포일러가 포함된 리뷰 보기</button>
        {:else}{#if expanded[r.id]?.title ?? r.title}<h3>{expanded[r.id]?.title ?? r.title}</h3>{/if}
          <!-- 본문 안 [[spoiler]] 자리에 부분 스포일러를 놓습니다. 전체 스포일러 리뷰는 펼친 뒤에만 여기까지 옵니다. -->
          <ReviewBody body={expanded[r.id]?.body ?? r.body} sectionIds={r.section_ids ?? []}
            sectionTitles={expanded[r.id]?.section_titles ?? r.section_titles} />
          {#if r.spoiler}<button id={"spoiler-toggle-"+r.id} class="textbutton" aria-expanded="true"
              on:click={async () => {
                delete expanded[r.id];
                expanded = { ...expanded };
                await tick();
                document.getElementById("spoiler-toggle-"+r.id)?.focus({preventScroll:true});
              }}>스포일러 다시 가리기</button
            >{/if}{/if}
        {#if r.tags.length}<div class="minitags">
          {#each r.tags as k}<small
              >{data.keywords.find((t) => t.id === k)?.icon} {data.keywords.find((t) => t.id === k)?.label}</small
            >{/each}
        </div>{/if}
        <ReviewActivity review={r} locked={r.spoiler && !expanded[r.id]} focus={focusComment?.review === r.id ? focusComment.comment : 0}
          on:change={e => rows = rows.map(item => item.id === r.id ? {...item,...e.detail} : item)} />
      </article>{:else}<div class="empty">
        {rows.length
          ? "선택한 조건에 맞는 리뷰가 없어요."
          : "첫 번째 플레이 후기를 남겨 주세요."}
      </div>{/each}
  {/if}{:else if !err}<Skeleton media title lines={4} label="시나리오를 불러오는 중" />{/if}
