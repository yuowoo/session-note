<script lang="ts">
  import TagManager from "$lib/TagManager.svelte";
  import WithdrawAccount from "$lib/WithdrawAccount.svelte";
  import ScenarioCard from "$lib/ScenarioCard.svelte";
  import Cover from "$lib/Cover.svelte";
  import Stars from "$lib/Stars.svelte";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import {
    session,
    profile,
    cards,
    demo,
    reviews,
    revealReview,
    client,
    rpc,
    loadProfile,
    friendly,
  } from "$lib/api";
  import { reviewRole, date, openReviewKey, type Review, type Card } from "$lib/model";
  import { pendingWithdrawal } from "$lib/withdrawal";
  const tabs = ["내 리뷰", "좋아요", "내 키워드", "계정"] as const;
  type Tab = typeof tabs[number];
  let tab: Tab = "내 리뷰";
  // Returning from the withdrawal re-login lands here; its dialog lives in the account tab.
  onMount(() => { if (pendingWithdrawal()) tab = "계정"; });

  let nick = "", nickMsg = "", nickErr = "", logoutErr = "", busy = false;
  $: nick = $profile?.nickname ?? "";

  // My reviews, with the real titles of my own spoiler reviews fetched on demand.
  let mine: Review[] | null = null, mineErr = "", titles: Record<number, string> = {}, sort: "new" | "rating" = "new";
  let task: Promise<Review[]>;
  $: task = $session ? reviews(null, true) : Promise.resolve([]);
  $: track(task);
  function track(t: Promise<Review[]>) {
    mine = null; mineErr = "";
    t.then(async rows => {
      if (t !== task) return;
      mine = rows;
      const hidden = rows.filter(r => r.spoiler && !r.title);
      const opened = await Promise.all(hidden.map(r => revealReview(r.id).then(x => [r.id, x.title] as const).catch(() => null)));
      if (t === task) titles = Object.fromEntries(opened.filter((x): x is readonly [number, string] => !!x));
    }, e => { if (t === task) mineErr = friendly(e); });
  }
  $: sorted = [...(mine ?? [])].sort((a, b) => sort === "rating"
    ? (b.rating ?? -1) - (a.rating ?? -1) || Date.parse(b.created_at) - Date.parse(a.created_at)
    : Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  const cardOf = (sid: number, all: Card[]) => all.find(c => c.id === sid);
  function openReview(r: Review, edit: boolean) {
    sessionStorage.setItem(openReviewKey, JSON.stringify({ sid: r.sid, id: r.id, edit }));
    void goto("#/scenario/" + r.sid);
  }

  // Liked scenarios (ids, newest like first).
  let liked: number[] | null = null, likedErr = "";
  $: if ($profile && !$demo) loadLikes();
  async function loadLikes() {
    likedErr = "";
    try { liked = await rpc<number[]>("my_liked_scenarios"); }
    catch (e) { likedErr = friendly(e); liked = []; }
  }
  $: likedCards = (liked ?? []).map(id => cardOf(id, $cards)).filter((c): c is Card => !!c);

  async function saveNick() {
    busy = true; nickErr = ""; nickMsg = "";
    try {
      await rpc("profile_save", { nick });
      await loadProfile();
      nickMsg = "닉네임을 저장했어요.";
    } catch (e) { nickErr = friendly(e); } finally { busy = false; }
  }
  async function logout() {
    busy = true; logoutErr = "";
    try {
      const res = await client().auth.signOut({ scope: "local" });
      if (res.error) throw res.error;
      session.set(null);
      profile.set(null);
      await goto("#/");
    } catch (e) { logoutErr = friendly(e); } finally { busy = false; }
  }
</script>

<svelte:head
  ><title>마이페이지 · 세션노트</title><meta
    name="robots"
    content="noindex,nofollow"
  /></svelte:head
>
<div class="sectionhead pagehead">
  <div>
    <div class="kicker">MY ARCHIVE</div>
    <h1>마이페이지</h1>
  </div>
</div>
{#if !$session}<section class="panel stack">
    <h2>내가 남긴 플레이 기록</h2>
    <p>로그인하면 내가 쓴 리뷰를 모아 볼 수 있어요. 비회원 리뷰는 시나리오 화면에서 작성할 때 정한 비밀번호로 수정·삭제할 수 있어요.</p>
    <a class="button primary fit" href="#/login">로그인</a>
  </section>
{:else if !$profile}<section class="panel stack">
    <h2>로그인 세션</h2>
    <p>회원 프로필이 없는 세션이에요. 로그아웃한 뒤 다시 로그인해 주세요.</p>
    <button class="fit" disabled={busy} on:click={logout}>로그아웃</button>
    {#if logoutErr}<p role="alert">{logoutErr}</p>{/if}
  </section>
{:else}
  <div class="profile-line">
    <strong class="profile-name">{$profile.nickname}</strong>
    <span class="muted">리뷰 {mine?.length ?? "–"} · 좋아요 {liked ? likedCards.length : "–"}</span>
  </div>
  <div class="page-tabs"><div class="segmented" role="group" aria-label="마이페이지 영역">
    {#each tabs as t}<button type="button" aria-pressed={tab === t} on:click={() => (tab = t)}>{t}{#if t === "내 리뷰" && mine}<span class="tab-count">{mine.length}</span>{:else if t === "좋아요" && liked}<span class="tab-count">{likedCards.length}</span>{/if}</button>{/each}
  </div></div>

  <div hidden={tab !== "내 리뷰"}>
    {#if mineErr}<p role="alert">{mineErr}</p>
    {:else if !mine}<p role="status">리뷰를 불러오는 중…</p>
    {:else if !mine.length}<div class="panel empty-state">
        <p>시나리오 탐색에서 첫 리뷰를 남겨 보세요.</p>
        <a class="button primary pill fit" href="#/">시나리오 탐색</a>
      </div>
    {:else}
      <div class="my-review-tools"><div class="segmented" role="group" aria-label="정렬">
        <button type="button" aria-pressed={sort === "new"} on:click={() => (sort = "new")}>최신순</button>
        <button type="button" aria-pressed={sort === "rating"} on:click={() => (sort = "rating")}>별점순</button>
      </div></div>
      <div class="my-reviews">
        {#each sorted as r (r.id)}{@const card = cardOf(r.sid, $cards)}<article class="my-review">
          <div class="my-review-thumb">{#if card}<Cover {card} />{:else}<img src="/art/0.webp" alt="" />{/if}</div>
          <div class="my-review-body">
            <span class="my-review-scenario">{card?.title ?? "숨겨진 시나리오"}</span>
            <small class="muted">{reviewRole(r.role, r.ho)} · {date(r.created_at)}</small>
            <Stars score={r.rating} />
            <p class="my-review-title">{r.title || titles[r.id] || (r.spoiler ? "스포일러 리뷰" : "제목 없음")}{#if r.spoiler}<span class="spoiler-chip">스포일러</span>{/if}</p>
            <div class="actions">
              <button type="button" class="pill" on:click={() => openReview(r, false)}>리뷰 보기</button>
              <button type="button" class="pill" on:click={() => openReview(r, true)}>수정</button>
            </div>
          </div>
        </article>{/each}
      </div>
    {/if}
  </div>

  <div hidden={tab !== "좋아요"}>
    {#if likedErr}<p role="alert">{likedErr}</p>
    {:else if !liked}<p role="status">불러오는 중…</p>
    {:else if !likedCards.length}<div class="panel empty-state"><p>마음에 드는 시나리오에 좋아요를 눌러 보세요.</p>
        <a class="button primary pill fit" href="#/">시나리오 탐색</a></div>
    {:else}<div class="cardgrid">{#each likedCards as c (c.id)}<ScenarioCard card={c} />{/each}</div>{/if}
  </div>

  <div hidden={tab !== "내 키워드"}>
    {#key $session.user.id}<TagManager />{/key}
  </div>

  <div hidden={tab !== "계정"}>
    <section class="panel stack account-panel">
      <form class="inlineform" on:submit|preventDefault={saveNick}>
        <label>닉네임<input required maxlength="30" bind:value={nick} /></label><button disabled={busy}>저장</button>
      </form>
      {#if nickErr}<p role="alert">{nickErr}</p>{:else if nickMsg}<p role="status">{nickMsg}</p>{/if}
      <div class="account-row">
        <button class="fit" disabled={busy} on:click={logout}>로그아웃</button>
        {#if logoutErr}<span role="alert">{logoutErr}</span>{/if}
      </div>
      <hr />
      <WithdrawAccount />
    </section>
  </div>
{/if}
