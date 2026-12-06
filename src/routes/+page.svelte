<script context="module" lang="ts">
  // Keep browse selections when the hash router remounts the list.
  const browse = { q: "", sort: "기본순", filters: false, groups: [] as string[], tags: [] as string[], all: false };
</script>

<script lang="ts">
  import ScenarioMeta from "$lib/ScenarioMeta.svelte";
  import Cover from "$lib/Cover.svelte";
  import ScenarioBadges from "$lib/ScenarioBadges.svelte";
  import ScenarioTags from "$lib/ScenarioTags.svelte";
  import { cards } from "$lib/api";
  import Icon from "$lib/Icon.svelte";
  import { fitText } from "$lib/fit-text";
  import { partyRows, partyFilterLabel, toggleParty, structures, matchesScenario, byScenarioLikes, pickRecommended } from "$lib/scenario-search";
  let { q, sort, filters, groups, tags, all } = browse;
  $: Object.assign(browse, { q, sort, filters, groups, tags, all });
  let idx = 0;
  let leaving: number | null = null;
  let leaveTimer: ReturnType<typeof setTimeout>;
  // The front card swings out and tucks in at its new depth; the rest slide forward.
  function go(i: number) {
    const target = (i + selection.length) % selection.length;
    if (target === idx) return;
    leaving = selection[idx]?.card.id ?? null;
    idx = target;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => (leaving = null), 700);
  }
  // Horizontal touch swipes flip the deck; vertical drags keep scrolling the page.
  let swipeStart: { x: number; y: number } | null = null;
  let swiped = false;
  function swipeDown(e: PointerEvent) {
    swiped = false;
    swipeStart = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY };
  }
  function swipeUp(e: PointerEvent) {
    if (!swipeStart) return;
    const dx = e.clientX - swipeStart.x, dy = e.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    swiped = true;
    go(idx + (dx < 0 ? 1 : -1));
  }
  function swallowSwipeClick(e: MouseEvent) {
    if (swiped) { e.preventDefault(); e.stopPropagation(); swiped = false; }
  }
  $: selection = pickRecommended($cards);
  $: featured = selection[idx] ?? selection[0];
  const reasons = {
    likes: { icon: "heart", label: "좋아요가 많아요" },
    rating: { icon: "star", label: "별점이 높아요" },
    reviews: { icon: "comment", label: "리뷰가 많아요" },
  } as const;
  $: rows = $cards.filter(c => matchesScenario(c,q,groups,tags,all))
    .sort((a, b) =>
      sort === "좋아요순"
        ? byScenarioLikes(a, b)
        : sort === "평점순"
        ? (b.rating ?? -1) - (a.rating ?? -1)
        : sort === "리뷰 많은순"
          ? b.review_count - a.review_count
          : sort === "최신 등록순"
            ? b.id - a.id
            : a.id - b.id,
    );
  function reset() {
    q = "";
    groups = []; tags = []; all = false;
  }
</script>

{#if featured}
  <div class="sectionhead hero-head">
    <div>
      <div class="kicker">ARCHIVE SELECTION</div>
      <h2>추천 시나리오</h2>
    </div>
    {#if selection.length > 1}
      <div class="hero-dots" role="group" aria-label="추천 시나리오 선택">
        {#each selection as { card, reason }, i (card.id)}
          <button type="button" aria-label={reasons[reason].label + ": " + card.title} aria-pressed={idx === i} on:click={() => go(i)}></button>
        {/each}
      </div>
    {/if}
  </div>
  <!-- The capture click only swallows the tap that ends a swipe. -->
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
  <section class="hero-deck" aria-label="추천 시나리오" style:--n={selection.length}
    on:pointerdown={swipeDown} on:pointerup={swipeUp} on:pointercancel={() => (swipeStart = null)} on:click|capture={swallowSwipeClick}>
    {#each selection as { card, reason }, i (card.id)}
      {@const depth = (i - idx + selection.length) % selection.length}
      {@const description = card.catchphrase?.trim() || card.intro?.trim()}
      <!-- Back cards are inert inside; a click on their visible edge brings them forward. Keyboard users have the dots and arrow. -->
      <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
      <article class="hero" class:back={depth !== 0} class:leaving={leaving === card.id} style:--depth={depth} aria-hidden={depth !== 0} on:click={() => depth && go(i)}>
        <div class="hero-copy" inert={depth !== 0}>
          <div class="hero-panel">
            <div class="kicker hero-rank"><Icon name={reasons[reason].icon} size={15} /> {reasons[reason].label}</div>
            <!-- The title fits its line on its own first; the translation sits beside it only if the rest of the line has room. -->
            <div class="hero-titleline">
              <h1 use:fitText={{ text: card.title, min: 18 }}>{card.title}</h1>
              {#if card.translation?.trim()}<span class="hero-translation">{card.translation}</span>{/if}
            </div>
            {#if description}<p class="hero-intro">{description}</p>{/if}
          </div>
          <div class="hero-actions">
            <span class="hero-stats">
              <span aria-label={"좋아요 " + (card.scenario_likes ?? 0) + "개"}><Icon name="heart" size={16}/>{card.scenario_likes ?? 0}</span>
              <span aria-label={"리뷰 " + card.review_count + "개"}><Icon name="comment" size={16}/>{card.review_count}</span>
              <span aria-label={card.rating == null ? "별점 없음" : "별점 " + card.rating.toFixed(1) + "점"}><Icon name="star" size={15}/>{card.rating == null ? "–" : card.rating.toFixed(1)}</span>
            </span>
            <a class="button primary" href={"#/scenario/" + card.id}><Icon name="book" size={17} />시나리오 살펴보기</a>
          </div>
        </div>
        <div class="hero-art" inert={depth !== 0}>
          <Cover card={card} alt={depth === 0 ? card.title + " 대표 이미지" : ""} />
          {#if selection.length > 1}
            <button type="button" class="hero-next" aria-label={"다음 시나리오: " + selection[(i + 1) % selection.length].card.title} on:click|stopPropagation={() => go(i + 1)}>
              <Icon name="chevron" size={20} />
            </button>
          {/if}
        </div>
      </article>
    {/each}
  </section>
{/if}
<section>
  <div class="sectionhead">
    <div>
      <div class="kicker">SCENARIO ARCHIVE</div>
      <h2>시나리오 탐색</h2>
    </div>
    <label class="search"
      ><Icon name="search" /><input
        aria-label="시나리오 검색"
        placeholder="시나리오, 태그 검색"
        bind:value={q}
      /></label
    >
  </div>
  <div class="browse">
    <button
      class:chosen={filters}
      aria-expanded={filters}
      on:click={() => (filters = !filters)}
      ><Icon name="filter" size={16} />상세 필터</button
    >
  </div>
  {#if filters}<div class="scenario-filters">
    <fieldset><legend>플레이 인원 <small>GM 제외 · 복수 선택</small></legend>
      {#each partyRows as row (row.key)}
        <div class="party-row" role="group" aria-label={row.label + " 플레이"}>
          <button type="button" class="party-all" aria-pressed={groups.includes(row.key)} title={row.all}
            on:click={() => (groups = toggleParty(groups, row.key))}>{row.label}</button>
          <div class="pills">{#each row.items as [key, label]}<label class="tagcheck" class:chosen={groups.includes(key)}>
            <input type="checkbox" checked={groups.includes(key)} on:change={() => (groups = toggleParty(groups, key))}/>{label}</label>{/each}</div>
        </div>
      {/each}
    </fieldset>
    <fieldset>
      <legend class="filter-legend">
        <span>시나리오 분류</span>
        <div class="segmented" role="group" aria-label="분류 검색 방식" class:idle={tags.length < 2}
          title={tags.length < 2 ? "분류를 두 개 이상 고르면 적용돼요" : undefined}>
          <button type="button" aria-pressed={!all} on:click={() => (all = false)}>하나라도 포함</button>
          <button type="button" aria-pressed={all} on:click={() => (all = true)}>모두 포함</button>
        </div>
      </legend>
      <div class="pills">{#each structures as t}<label class="tagcheck" class:chosen={tags.includes(t)}>
        <input type="checkbox" bind:group={tags} value={t}/>{t}</label>{/each}</div>
    </fieldset>
  </div>{/if}
  {#if groups.length || tags.length || q || all}<div class="pills chosen-filters">
    {#each groups as key (key)}
      <button aria-label={partyFilterLabel(key) + " 해제"} on:click={() => (groups = groups.filter(g => g !== key))}>{partyFilterLabel(key)} ×</button>{/each}
    {#each tags as t}<button on:click={()=>tags=tags.filter(tag=>tag!==t)}>{t} ×</button>{/each}
    {#if tags.length>1}<small>{all?"모두 포함":"하나라도 포함"}</small>{/if}
    <button class="textbutton" on:click={reset}>전체 초기화</button>
  </div>{/if}
  <div class="countline">
    <span aria-live="polite">검색 결과 <b>{rows.length}</b>개</span><select
      aria-label="시나리오 정렬"
      bind:value={sort}
      >{#each ["기본순", "최신 등록순", "평점순", "좋아요순", "리뷰 많은순"] as s}<option
          >{s}</option
        >{/each}</select
    >
  </div>
  <div class="cardgrid">
    {#each rows as c}<a class="card" href={"#/scenario/" + c.id}
        ><div class="thumb">
          <Cover card={c} />
          <ScenarioBadges rule={c.system_name} score={c.rating}
            voters={c.rating_count ?? (c.rating == null ? 0 : c.review_count)} onCover/>
        </div>
        <div class="cardbody">
          <div class="card-titles">
            <h3>{c.title}</h3>
            {#if c.translation?.trim()}<span>{c.translation}</span>{/if}
          </div>
          {#if c.catchphrase?.trim()}<p class="card-catchphrase">{c.catchphrase}</p>{/if}
          <ScenarioMeta card={c}/>
          {#if c.tags.length}<div class="cardfoot"><ScenarioTags tags={c.tags} limit={3}/></div>{/if}
        </div></a
      >{/each}
  </div>
  {#if !rows.length}<div class="empty">
      조건에 맞는 시나리오가 없습니다. <button on:click={reset}
        >필터 초기화</button
      >
    </div>{/if}
</section>
