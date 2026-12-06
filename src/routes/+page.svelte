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
  import { parties, structures, matchesScenario } from "$lib/scenario-search";
  let { q, sort, filters, groups, tags, all } = browse;
  $: Object.assign(browse, { q, sort, filters, groups, tags, all });
  let idx = 0;
  $: featured = $cards[idx % ($cards.length || 1)];
  $: rows = $cards.filter(c => matchesScenario(c,q,groups,tags,all))
    .sort((a, b) =>
      sort === "좋아요순"
        ? (b.scenario_likes ?? 0) - (a.scenario_likes ?? 0) || Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? "") || b.id - a.id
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

{#if featured}<section class="hero" aria-label="추천 시나리오">
    <div class="hero-copy">
      <div class="kicker"><Icon name="spark" size={15} /> 아카이브 셀렉션</div>
      <h1>{featured.title}</h1>
      <p class="hero-intro">{featured.intro}</p>
      <div class="hero-actions">
        <a class="button primary" href={"#/scenario/" + featured.id}
          ><Icon name="book" size={17} />시나리오 살펴보기</a
        >
        <div class="slides">
          {#each $cards.slice(0, 3) as c, i}<button
              class:selected={idx === i}
              aria-label={c.title + " 추천 보기"}
              aria-pressed={idx === i}
              on:click={() => (idx = i)}
            ></button>{/each}
        </div>
      </div>
    </div>
    <div class="hero-art"><Cover card={featured} alt={featured.title + " 대표 이미지"} /></div>
  </section>{/if}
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
      <div class="pills">{#each parties as [key,label]}<label class="tagcheck" class:chosen={groups.includes(key)}>
        <input type="checkbox" bind:group={groups} value={key}/>{label}</label>{/each}</div>
    </fieldset>
    <fieldset><legend>시나리오 분류</legend>
      <div class="pills">{#each structures as t}<label class="tagcheck" class:chosen={tags.includes(t)}>
        <input type="checkbox" bind:group={tags} value={t}/>{t}</label>{/each}</div>
    </fieldset>
    <label>분류 검색 방식<select bind:value={all}>
      <option value={false}>선택한 태그 중 하나 이상 포함 (OR)</option>
      <option value={true}>선택한 태그 모두 포함 (AND)</option></select></label>
  </div>{/if}
  {#if groups.length || tags.length || q || all}<div class="pills chosen-filters">
    {#each parties.filter(([key])=>groups.includes(key)) as [key,label]}
      <button aria-label={label+" 해제"} on:click={()=>groups=groups.filter(g=>g!==key)}>{label} ×</button>{/each}
    {#each tags as t}<button on:click={()=>tags=tags.filter(tag=>tag!==t)}>{t} ×</button>{/each}
    {#if tags.length>1}<small>{all?"모두 포함 (AND)":"하나 이상 (OR)"}</small>{/if}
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
