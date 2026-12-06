<script lang="ts">
  import Skeleton from "$lib/Skeleton.svelte";
  import TagManager from "$lib/TagManager.svelte";
  import WithdrawAccount from "$lib/WithdrawAccount.svelte";
  import ScenarioCard from "$lib/ScenarioCard.svelte";
  import Cover from "$lib/Cover.svelte";
  import Stars from "$lib/Stars.svelte";
  import Icon from "$lib/Icon.svelte";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import {
    session,
    profile,
    cards,
    demo,
    reviews,
    client,
    rpc,
    loadProfile,
    friendly,
  } from "$lib/api";
  import { reviewRole, date, openReviewKey, type Review, type Card, type Message } from "$lib/model";
  type Category = NonNullable<Message["category"]>;
  import { pendingWithdrawal } from "$lib/withdrawal";
  import { toast } from "$lib/toast";
  import { unreadNotices, refreshNotices, noticeText, type Notice } from "$lib/notifications";
  const tabs = ["알림", "내 글", "좋아요", "내 키워드", "계정"] as const;
  type Tab = typeof tabs[number];
  let tab: Tab = "내 글";
  // Returning from the withdrawal re-login lands here; its dialog lives in the account tab.
  // Otherwise new notifications, if any, open first.
  onMount(async () => {
    if (pendingWithdrawal()) { tab = "계정"; return; }
    await refreshNotices();
    if ($unreadNotices > 0 && tab === "내 글") tab = "알림";
  });

  // Opening the tab lists the latest notifications, then marks them all seen (the list keeps its "new" marks).
  let notices: Notice[] | null = null, noticesErr = "", noticeSeq = 0;
  $: if (tab === "알림" && $profile && !$demo) void loadNotices();
  async function loadNotices() {
    const mine = ++noticeSeq;
    noticesErr = "";
    try {
      const rows = await rpc<Notice[]>("my_notifications");
      if (mine !== noticeSeq) return;
      notices = rows;
      if (rows.some(n => n.unread)) { await rpc("mark_notifications_seen"); unreadNotices.set(0); }
    } catch (e) { if (mine === noticeSeq) { noticesErr = friendly(e); notices = notices ?? []; } }
  }
  const noticeReview = (n: Notice) => n.review_title?.trim() ? `‘${n.review_title.trim()}’` : "리뷰";

  let nick = "", nickErr = "", logoutErr = "", busy = false;
  $: nick = $profile?.nickname ?? "";

  import { reviewPreview } from "$lib/markdown";
  let mine: Review[] | null = null, mineErr = "", sort: "new" | "likes" = "new";
  let task: Promise<Review[]>;
  $: task = $session ? reviews(null, true) : Promise.resolve([]);
  $: track(task);
  function track(t: Promise<Review[]>) {
    mine = null; mineErr = "";
    t.then(rows => {
      if (t !== task) return;
      mine = rows;
    }, e => { if (t === task) mineErr = friendly(e); });
  }
  // 좋아요순 shows how others reacted; ties fall back to comments, then newest.
  $: sorted = [...(mine ?? [])].sort((a, b) => sort === "likes"
    ? (b.likes ?? 0) - (a.likes ?? 0) || (b.comments ?? 0) - (a.comments ?? 0) || Date.parse(b.created_at) - Date.parse(a.created_at)
    : Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  const cardOf = (sid: number, all: Card[]) => all.find(c => c.id === sid);
  function openReview(r: Review, edit: boolean) {
    sessionStorage.setItem(openReviewKey, JSON.stringify({ sid: r.sid, id: r.id, edit }));
    void goto("#/scenario/" + r.sid);
  }

  // My review comments and completer-community posts, shown beside my reviews under "내 글".
  type MyComment = { id: number; rid: number; sid: number; scenario: string; reply: boolean; body: string; created_at: string;
    admin_edited: boolean; review_title: string | null; review_spoiler: boolean; review_nickname: string };
  type MyPost = { id: number; sid: number; scenario: string; category: Category; body: string; created_at: string };
  let kind: "review" | "comment" | "post" = "review";
  let activity: { comments: MyComment[]; posts: MyPost[] } | null = null, activityErr = "";
  $: if ($profile && !$demo) loadActivity();
  async function loadActivity() {
    activityErr = "";
    try { activity = await rpc("my_activity"); }
    catch (e) { activityErr = friendly(e); activity = { comments: [], posts: [] }; }
  }
  const categoryLabels: Record<Category, string> = { general: "일반", tip: "개변 공유", info: "정보" };
  const reviewName = (c: MyComment) => c.review_spoiler ? "스포일러 리뷰" : c.review_title?.trim() || c.review_nickname + " 님의 리뷰";
  function openAt(sid: number, ask: { id?: number; room?: boolean; comment?: number }) {
    sessionStorage.setItem(openReviewKey, JSON.stringify({ sid, id: ask.id ?? 0, edit: false, room: !!ask.room, comment: ask.comment ?? 0 }));
    void goto("#/scenario/" + sid);
  }
  $: written = (mine?.length ?? 0) + (activity ? activity.comments.length + activity.posts.length : 0);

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
    busy = true; nickErr = "";
    try {
      await rpc("profile_save", { nick });
      await loadProfile();
      toast("닉네임을 저장했어요.");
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
      toast("로그아웃했어요.");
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
    {#each tabs as t}<button type="button" aria-pressed={tab === t} on:click={() => (tab = t)}>{t}{#if t === "알림" && $unreadNotices > 0}<span class="tab-badge">{$unreadNotices > 99 ? "99+" : $unreadNotices}</span>{:else if t === "내 글" && mine}<span class="tab-count">{written}</span>{:else if t === "좋아요" && liked}<span class="tab-count">{likedCards.length}</span>{/if}</button>{/each}
  </div></div>

  <div hidden={tab !== "알림"}>
    {#if noticesErr}<p role="alert">{noticesErr}</p>{/if}
    {#if $demo}<div class="panel empty-state"><p>데모 모드에서는 알림을 받을 수 없어요.</p></div>
    {:else if !notices}<Skeleton lines={3} label="알림을 불러오는 중" />
    {:else}
      {#each notices as n (n.kind + n.id)}{#if n.kind === "inquiry_answer"}<article class="notice" class:unread={n.unread}>
        <span class="notice-head"><Icon name="comment" size={15} /><strong>{noticeText(n)}</strong>{#if n.unread}<span class="notice-new">새 알림</span>{/if}</span>
        <small class="muted">{n.scenario ? n.scenario + " · " : ""}{date(n.created_at)}</small>
        <span class="notice-sent">내가 보낸 제보 · {n.detail}</span>
        <p class="notice-answer">{n.excerpt}</p>
      </article>{:else}<button type="button" class="notice" class:unread={n.unread} on:click={() => openAt(n.sid ?? 0, { id: n.rid ?? 0, comment: n.id })}>
        <span class="notice-head"><Icon name="comment" size={15} /><strong>{noticeText(n)}</strong>{#if n.unread}<span class="notice-new">새 알림</span>{/if}</span>
        <small class="muted">{n.scenario} · {noticeReview(n)} · {date(n.created_at)}</small>
        <span class="notice-body">{n.excerpt ?? "스포일러가 포함된 " + (n.kind === "comment" ? "댓글" : "답글")}</span>
      </button>{/if}{:else}<div class="panel empty-state"><p>내 리뷰에 댓글이 달리거나 내 댓글에 답글이 달리면 여기에서 알려 드려요.</p></div>{/each}
      <p class="muted notice-note">최근 알림 50개까지 보여요.</p>
    {/if}
  </div>

  <div hidden={tab !== "내 글"}>
    <div class="my-review-tools">
      <div class="segmented" role="group" aria-label="글 종류">
        <button type="button" aria-pressed={kind === "review"} on:click={() => (kind = "review")}>리뷰{#if mine}<span class="tab-count">{mine.length}</span>{/if}</button>
        <button type="button" aria-pressed={kind === "comment"} on:click={() => (kind = "comment")}>댓글{#if activity}<span class="tab-count">{activity.comments.length}</span>{/if}</button>
        <button type="button" aria-pressed={kind === "post"} on:click={() => (kind = "post")}>커뮤니티 글{#if activity}<span class="tab-count">{activity.posts.length}</span>{/if}</button>
      </div>
      {#if kind === "review" && mine?.length}<div class="segmented" role="group" aria-label="정렬">
        <button type="button" aria-pressed={sort === "new"} on:click={() => (sort = "new")}>최신순</button>
        <button type="button" aria-pressed={sort === "likes"} on:click={() => (sort = "likes")}>좋아요순</button>
      </div>{/if}
    </div>
    {#if kind !== "review"}
      {#if activityErr}<p role="alert">{activityErr}</p>
      {:else if !activity}<Skeleton lines={3} />
      {:else if kind === "comment"}
        {#each activity.comments as c (c.id)}<article class="my-activity">
          <div class="my-activity-head"><span class="my-review-scenario">{c.scenario}</span>{#if c.reply}<span class="room-chip">답글</span>{/if}</div>
          <small class="muted">{reviewName(c)}에 남긴 {c.reply ? "답글" : "댓글"} · {date(c.created_at)}{#if c.admin_edited} · 관리자에 의해 수정됨{/if}</small>
          <p class="my-activity-body">{c.body}</p>
          <div class="actions"><button type="button" class="pill" on:click={() => openAt(c.sid, { id: c.rid })}>리뷰에서 보기</button></div>
        </article>{:else}<div class="panel empty-state"><p>리뷰에 남긴 댓글과 답글이 여기에 모여요.</p></div>{/each}
      {:else}
        {#each activity.posts as m (m.id)}<article class="my-activity">
          <div class="my-activity-head"><span class="my-review-scenario">{m.scenario}</span><span class="room-chip" data-category={m.category ?? "general"}>{categoryLabels[m.category ?? "general"]}</span></div>
          <small class="muted">완주자 커뮤니티 · {date(m.created_at)}</small>
          <p class="my-activity-body">{m.body}</p>
          <div class="actions"><button type="button" class="pill" on:click={() => openAt(m.sid, { room: true })}>커뮤니티에서 보기</button></div>
        </article>{:else}<div class="panel empty-state"><p>완주자 커뮤니티에 쓴 글이 여기에 모여요.</p></div>{/each}
      {/if}
    {:else if mineErr}<p role="alert">{mineErr}</p>
    {:else if !mine}<Skeleton lines={3} label="리뷰를 불러오는 중" />
    {:else if !mine.length}<div class="panel empty-state">
        <p>시나리오 탐색에서 첫 리뷰를 남겨 보세요.</p>
        <a class="button primary pill fit" href="#/">시나리오 탐색</a>
      </div>
    {:else}
      <div class="my-reviews">
        {#each sorted as r (r.id)}{@const card = cardOf(r.sid, $cards)}<article class="my-review">
          <div class="my-review-thumb">{#if card}<Cover {card} />{:else}<img src="/art/0.webp" alt="" />{/if}</div>
          <div class="my-review-body">
            <span class="my-review-scenario">{card?.title ?? "숨겨진 시나리오"}</span>
            <small class="muted">{reviewRole(r.role, r.ho)} · {date(r.created_at)}</small>
            <Stars score={r.rating} />
            <p class="my-review-title">{reviewPreview(r)}</p>
            <span class="my-review-reactions muted"><span aria-label={"좋아요 " + (r.likes ?? 0) + "개"}><Icon name="heart" size={14} />{r.likes ?? 0}</span>
              <span aria-label={"댓글 " + (r.comments ?? 0) + "개"}><Icon name="comment" size={14} />{r.comments ?? 0}</span></span>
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
    {:else if !liked}<Skeleton lines={3} />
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
      {#if nickErr}<p role="alert">{nickErr}</p>{/if}
      <div class="account-row">
        <button class="fit" disabled={busy} on:click={logout}>로그아웃</button>
        {#if logoutErr}<span role="alert">{logoutErr}</span>{/if}
      </div>
      <hr />
      <WithdrawAccount />
    </section>
  </div>
{/if}
