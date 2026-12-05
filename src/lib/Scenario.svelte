<script lang="ts">
  import ScenarioIntro from "./ScenarioIntro.svelte";
  import ReviewOptions from "./ReviewOptions.svelte";
  import ReviewActivity from "./ReviewActivity.svelte";
  import { partyLabel, timeLabel } from "./scenario-search";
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
    session,
  } from "./api";
  import {
    type Detail,
    type Review,
    type SectionDraft, reviewRole,
    filterReviews,
    percent,
    date,
  } from "./model";
  import SpoilerSection from "./SpoilerSection.svelte";
  let editSections:SectionDraft[]=[];
  import ReviewForm from "./ReviewForm.svelte";
  import Room from "./Room.svelte";
  import Icon from "./Icon.svelte";
  export let sid: number;
  let data: Detail,
    rows: Review[] = [],
    err = "",
    notice = "",
    tab = "공개 리뷰",
    role = "",
    sort = "new",
    selected: number[] = [],
    all = false,
    showAll = false,
    filtersOpen = false,
    writing = false,
    edit: Review | null = null,
    expanded: Record<number, { title: string; body: string;section_titles?:(string|null)[] }> = {},
    busy = false,
    suggestion = "",
    reportId = 0,
    reason = "",
    formTop: HTMLDivElement;
  async function load() {
    [data, rows] = await Promise.all([detail(sid), reviews(sid)]);
    selected = selected.filter(id => data.keywords.some(k => k.id === id && k.hits > 0));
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
  onMount(() => {
    run(load);
  });
  function toggle(id: number) {
    selected = selected.includes(id)
      ? selected.filter((t) => t !== id)
      : [...selected, id];
    if (selected.length < 2) all = false;
  }
  function resetFilters() {
    role = "";
    selected = [];
    all = false;
  }
  async function openForm(r: Review | null = null) {
    const record=r?.spoiler?{...r,...await revealReview(r.id)}:r;
    const parts=await Promise.all((record?.section_ids??[]).map(async(section_id,i)=>({
      title:record?.section_titles?.[i]??'',
      body:await rpc<string>("open_review_section",{section_id})
    })));
    editSections=parts;
    edit=record;
    writing = true;
    await tick();
    formTop?.scrollIntoView();
  }
  $: keywords = (data?.keywords ?? []).filter(k => k.hits > 0)
    .sort((a,b) => b.hits - a.hits || a.label.localeCompare(b.label, "ko") || a.id - b.id);
  $: useful = keywords.some(k => k.hits < rows.length);
  $: voiceTime = timeLabel(data?.card.voice_min,data?.card.voice_max);
  $: textTime = timeLabel(data?.card.text_min,data?.card.text_max);
  $: overallVoters = rows.filter(r => r.rating != null).length;
  $: visible = filterReviews(rows, role, selected, all, sort);
</script>

<a class="crumb" href="#/">시나리오 탐색</a> <span class="muted"> / 상세</span>
{#if err}<p role="alert">
    {err} <button on:click={() => run(load)}>다시 불러오기</button>
  </p>{/if}
{#if data}<section class="detailhead">
    <Cover card={data.card} />
    <div>
      <div class="kicker">{data.card.system_name}</div>
        <div class="card-titles">
        <h1>{data.card.title}</h1> {#if data.card.translation}
        <p class="translation">{data.card.translation}</p>{/if}
      </div>
      {#if data.card.catchphrase}<p class="catchphrase">{data.card.catchphrase}</p>{/if}
      {#if data.card.writer}<p class="bywriter">라이터 · {data.card.writer}</p>{/if}
      <div class="meta"><span><Icon name="users" />{partyLabel(data.card)}</span><span>리뷰 {data.card.review_count}건</span></div>
      {#if voiceTime || textTime}
        <div class="play-times">
          {#if voiceTime}<span>보이스 세션 · {voiceTime}</span>{/if}
          {#if textTime}<span>텍스트 세션 · {textTime}</span>{/if}
        </div>
      {/if}
      {#if data.card.tags.length}<div class="minitags">
        {#each data.card.tags as t}<small>{t}</small>{/each}
      </div>{/if}
    </div>
  </section>
  {#if data.card.intro.trim() || data.card.links?.length}
    <section class="scenario-notes panel">
      {#if data.card.intro.trim()}
        {#key data.card.id}<ScenarioIntro intro={data.card.intro}/>{/key}
      {/if}
      {#if data.card.links?.length}
        <div><h2>관련 링크</h2><ul>
          {#each data.card.links as link}
            <li>{link.name} <span aria-hidden="true">🔗</span> : <a href={link.url} target="_blank" rel="noopener noreferrer">{link.url}</a></li>
          {/each}
        </ul></div>
      {/if}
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
            >
          </div>{/each}
      </section>
      <section class="panel">
        <div class="kicker">KEYWORDS</div>
        <h2>키워드로 보는 후기</h2>
        {#if keywords.length}<small>전체 리뷰 중 해당 키워드를 선택한 비율 · 복수 선택</small>
        <div class="bars">
          {#each keywords.slice(0, showAll ? undefined : 5) as k}<button
              class:chosen={selected.includes(k.id)}
              aria-pressed={selected.includes(k.id)}
              on:click={() => toggle(k.id)}
              ><i
                style={"width:" + percent(k.hits, data.card.review_count) + "%"}
              ></i><span><small>{k.icon}</small> {k.label}</span><b
                >{k.hits}회 · {percent(k.hits, data.card.review_count)}%</b
              ></button
            >{/each}
        </div>
        {#if keywords.length > 5}<button class="textbutton" on:click={() => (showAll = !showAll)}
          >{showAll ? "접기" : "모든 키워드 보기"}</button
        >{/if}{:else}<p class="muted">아직 사용된 후기 키워드가 없어요.</p>{/if}
      </section>
    </div>
    <div class="sectionhead">
      <h2>플레이 리뷰 <em>{rows.length}</em></h2>
      <button class="primary" on:click={() => run(() => openForm())}
        ><Icon name="pen" size={16} />리뷰 작성</button
      >
    </div>
    <div bind:this={formTop}>
      {#if writing}{#key edit?.id}<ReviewForm
            {data}
            review={edit} initialSections={editSections}
            on:cancel={() => (writing = false)}
            on:saved={() =>
              run(async () => {
                writing = false;
                expanded = {};
                await load();
                notice = "리뷰를 저장했어요.";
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
        <button class="review-filter-toggle" aria-expanded={filtersOpen} aria-controls="review-keywords"
          on:click={() => filtersOpen = !filtersOpen}>후기 필터{selected.length ? ' · ' + selected.length : ''} {filtersOpen ? '▴' : '▾'}</button>
        <div id="review-keywords" hidden={!filtersOpen}>
          <div class="pills">{#each keywords as k (k.id)}
            <button aria-pressed={selected.includes(k.id)} class:chosen={selected.includes(k.id)}
              on:click={() => toggle(k.id)}>{k.icon} {k.label} <small>{k.hits}건</small></button>
          {/each}</div>
        </div>
      {/if}
      {#if selected.length >= 2}
        <label>키워드 조건<select bind:value={all}>
          <option value={false}>선택한 키워드 중 하나라도 포함 (OR)</option>
          <option value={true}>선택한 키워드 모두 포함 (AND)</option>
        </select></label>
      {/if}
      {#if role || selected.length}
        <div class="pills">{#each keywords.filter(k => selected.includes(k.id)) as k}
          <button aria-label={k.label + ' 해제'} on:click={() => toggle(k.id)}>{k.label} ×</button>
        {/each}
          <button class="textbutton" on:click={resetFilters}>필터 초기화</button>
        </div>
        <small role="status">전체 {rows.length}건 중 {visible.length}건</small>
      {/if}
    </div>
    {#if notice}<p role="status">{notice}</p>{/if}
    {#each visible as r (r.id)}<article class="entry review-card">
        <div class="review-byline">
          <div class="meta">
          <strong>{r.nickname}{r.guest_code ? " #"+r.guest_code : ""}{r.guest ? " · 비회원" : ""}</strong>{#if r.admin_edited}<small>관리자에 의해 수정됨</small>{/if}<small
            >{reviewRole(r.role,r.ho)}</small
          ><time datetime={r.created_at}>{date(r.created_at)}</time>
          </div>
          {#if r.owned}<ReviewOptions {busy}
            on:edit={() => run(() => openForm(r))}
            on:remove={() => {
              if (confirm("이 리뷰를 삭제할까요?")) run(async () => {
                await rpc("remove_review", { r: r.id });
                await Promise.all([load(), refreshCards()]);
              });
            }} />
          {:else if $profile}<button class="review-report" on:click={() => reportId = r.id}>신고</button>{/if}
        </div>
        <div class="overall-score"><small>전체 만족도</small> <Stars score={r.rating} /></div>
        <div class="review-subscores">
          {#each data.criteria.filter(k => !k.kp_only || r.points[k.id] != null) as k}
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
        {#if r.spoiler && !expanded[r.id]}
          <button id={"spoiler-toggle-"+r.id} class="spoiler-cover" aria-expanded="false" disabled={busy}
            on:click={() => run(async () => {
              const revealed = await revealReview(r.id);
              expanded = { ...expanded, [r.id]: revealed };
              await tick();
              document.getElementById("spoiler-toggle-"+r.id)?.focus({preventScroll:true});
            })}><Icon name="lock" size={16} />스포일러가 포함된 리뷰 보기</button>
        {:else}<h3>{expanded[r.id]?.title ?? r.title}</h3>
          <p class="body">{expanded[r.id]?.body ?? r.body}</p>
          {#if r.spoiler}<button id={"spoiler-toggle-"+r.id} class="textbutton" aria-expanded="true"
              on:click={async () => {
                delete expanded[r.id];
                expanded = { ...expanded };
                await tick();
                document.getElementById("spoiler-toggle-"+r.id)?.focus({preventScroll:true});
              }}>스포일러 다시 가리기</button
            >{/if}{/if}
        {#if !r.spoiler || expanded[r.id]}
          {#each r.section_ids??[] as sectionId,i (sectionId)}<SpoilerSection {sectionId} title={(expanded[r.id]?.section_titles??r.section_titles)?.[i]||"스포일러 "+(i+1)}/>{/each}
        {/if}
        {#if r.tags.length}<div class="minitags">
          {#each r.tags as k}<small
              >{data.keywords.find((t) => t.id === k)?.icon} {data.keywords.find((t) => t.id === k)?.label}</small
            >{/each}
        </div>{/if}
        {#if reportId === r.id}<form
            on:submit|preventDefault={() =>
              run(async () => {
                await rpc("report_item", {
                  r: r.id,
                  m: null,
                  reason_in: reason,
                });
                reportId = 0;
                reason = "";
                notice = "신고가 접수됐어요.";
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
        <ReviewActivity review={r} locked={r.spoiler && !expanded[r.id]}
          on:change={e => rows = rows.map(item => item.id === r.id ? {...item,...e.detail} : item)} />
      </article>{:else}<div class="empty">
        {rows.length
          ? "선택한 조건에 맞는 리뷰가 없어요."
          : "첫 번째 플레이 후기를 남겨 주세요."}
      </div>{/each}
    {#if $session && rows.some((r) => r.owned)}<details class="panel">
        <summary>새 리뷰 키워드 제안</summary>
        <form
          class="stack"
          on:submit|preventDefault={() =>
            run(async () => {
              await rpc("suggest_keyword", {
                label_in: suggestion,
                kind_in: "중립",
              });
              suggestion = "";
              notice = "관리자 검토를 요청했어요.";
            })}
        >
          <label
            >키워드<input
              required
              maxlength="40"
              bind:value={suggestion}
            /></label
          ><button disabled={busy}>제안 등록</button>
        </form>
      </details>{/if}
  {/if}{:else if !err}<p role="status">시나리오를 불러오는 중…</p>{/if}
