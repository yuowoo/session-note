<script lang="ts">
  import {get} from "svelte/store";
  import { onMount, tick } from "svelte";
  import { navigating, page } from "$app/stores";
  import { afterNavigate } from "$app/navigation";
  import Skeleton from "$lib/Skeleton.svelte";
  import {
    db,rpc,
    demo,
    session,
    profile,
    loadProfile,
    initializeCatalog,
    friendly,
  } from "$lib/api";
  import { pendingKey, pendingWithdrawal, completed } from "$lib/withdrawal";
  import Toaster from "$lib/Toaster.svelte";
  import { toast } from "$lib/toast";
  import Icon from "$lib/Icon.svelte";
  import { unreadNotices, openInquiries, refreshNotices } from "$lib/notifications";
  import "../style.css";
  let ready = false,
    err = "";
  // New-notification dot: re-checked on sign-in, on every page change and when the window comes back into focus.
  $: if (ready) void ($profile, $page.url.href, refreshNotices());
  async function init() {
    err = "";
    try {
      const pending = pendingWithdrawal();
      if (pending && db && await completed(pending.ticket)) {
        await db.auth.signOut({scope:"local"});
        session.set(null); profile.set(null);
        sessionStorage.removeItem(pendingKey);
        history.replaceState(history.state,"","/#/");
        toast("회원 탈퇴가 완료됐어요.");
      }
      await initializeCatalog();
      if (db && !$demo) {
        const params=new URLSearchParams(location.search);
        const code=params.get("code");
        if(params.has("error") || location.hash.startsWith("#error=")){
          sessionStorage.removeItem(pendingKey);
          history.replaceState(history.state,"","/#/login");
          sessionStorage.removeItem("session-note-oauth-return");
          sessionStorage.removeItem("afterroll-google-return");
          throw Error("소셜 로그인이 완료되지 않았어요. 다시 로그인해 주세요.");
        }
        if(code){
          const result=await db.auth.exchangeCodeForSession(code);
          history.replaceState(history.state,"","/");
          if(result.error)throw Error("로그인 요청이 만료됐어요. 로그인 화면에서 다시 시도해 주세요.");
        }
        const { data, error } = await db.auth.getSession();
        if (error) throw error;
        session.set(data.session);
        await loadProfile();
        const destination=sessionStorage.getItem("session-note-oauth-return") ?? sessionStorage.getItem("afterroll-google-return");
        if(data.session && code){
          if(!get(profile)){await rpc("profile_save",{nick:"탐사자"});await loadProfile()}
          sessionStorage.removeItem("afterroll-google-return");
          sessionStorage.removeItem("session-note-oauth-return");
          location.hash=destination && /^#\/scenario\/\d+$/.test(destination)?destination:"#/me";
        }
      }
      ready = true;
    } catch (e) {
      err = friendly(e);
    }
  }
  // A new page rises in softly. Only the route counts: a changed query (filters, tabs) does not replay it.
  let main: HTMLElement;
  let lastRoute = "";
  afterNavigate(() => {
    const route = location.hash.split("?")[0] || "#/";
    if (route === lastRoute) return;
    const first = !lastRoute;
    lastRoute = route;
    if (first || !main || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    main.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
      { duration: 260, easing: "cubic-bezier(.2, .7, .3, 1)" });
  });
  // One underline for the menu, sliding to the current item.
  let menu: HTMLElement;
  let bar = { left: 0, width: 0, shown: false, slide: false };
  // Slides only from a visible spot; after a resize, or reappearing after a page without a menu item, it just appears.
  async function placeBar(slideOk = true) {
    await tick();
    const current = menu?.querySelector<HTMLElement>("a[aria-current]");
    const slide = slideOk && bar.shown;
    bar = current ? { left: current.offsetLeft, width: current.offsetWidth, shown: true, slide } : { ...bar, shown: false };
  }
  $: $page.route.id, $profile?.admin, menu && placeBar();
  onMount(() => {
    const watch = new ResizeObserver(() => placeBar(false));
    watch.observe(menu);
    document.fonts?.ready.then(() => placeBar(false));
    return () => watch.disconnect();
  });
  onMount(() => {
    let live = true;
    const sub = db?.auth.onAuthStateChange((_event, s) => {
      if ($demo) return;
      session.set(s);
      if (!s) profile.set(null);
      setTimeout(() => {
        if (live) loadProfile().catch((e) => (err = friendly(e)));
      }, 0);
    });
    init();
    return () => {
      live = false;
      sub?.data.subscription.unsubscribe();
    };
  });
</script>

<svelte:head
  ><title>세션노트 · TRPG 시나리오 아카이브</title><meta
    name="description"
    content="TRPG 시나리오를 탐색하고 세션이 끝난 뒤의 감상을 기록하세요."
  /></svelte:head
>
<a
  class="skip"
  href="#main"
  on:click|preventDefault={() => document.getElementById("main")?.focus()}
  >본문으로 이동</a
>
<svelte:window on:focus={() => { if (ready) void refreshNotices(); }} />
<header>
  <div class="wrap nav">
    <a class="brand" href="#/"
      ><span class="logo"><Icon name="notebook" size={35} /></span>세션노트</a
    >
    <nav aria-label="주 메뉴" bind:this={menu}>
      <a aria-current={$page.route.id === "/" ? "page" : $page.route.id === "/scenario/[id]" ? "location" : undefined} href="#/">시나리오 탐색</a>
      <a aria-current={$page.route.id === "/me" ? "page" : undefined} href="#/me">마이페이지{#if $unreadNotices > 0}<span class="nav-dot" role="img" aria-label={"새 알림 " + $unreadNotices + "개"}></span>{/if}</a>
      {#if $profile?.admin}
        <a aria-current={$page.route.id === "/admin" ? "page" : undefined} href="#/admin">관리{#if $openInquiries > 0}<span class="nav-dot" role="img" aria-label={"새 제보 " + $openInquiries + "개"}></span>{/if}</a>
      {/if}
      <span class="nav-bar" class:slide={bar.slide} class:shown={bar.shown} aria-hidden="true"
        style:width={bar.width + "px"} style:transform={"translateX(" + bar.left + "px)"}></span>
    </nav>
    <a class="account" href={$session ? "#/me" : "#/login"}
      ><Icon name="user" size={16} />{$profile?.nickname ??
        ($session ? "내 계정" : "로그인")}</a
    >
  </div>
</header>
{#if $navigating}<div class="progress" role="status" aria-label="이동 중"></div>{/if}
<main class="wrap" id="main" tabindex="-1" bind:this={main}>
  {#if ready && $demo && db}<p class="setupnotice">
      운영 DB 준비 중 · 지금은 예시 리뷰를 읽을 수 있습니다.
    </p>{/if}
  {#if err}<section class="panel" role="alert">
      <h2>자료를 불러올 수 없어요</h2>
      <p>{err}</p>
      <button on:click={init}>다시 시도</button> <button on:click={()=>{location.hash="/login";location.reload()}}>로그인 화면</button>
    </section>{:else if !ready}<Skeleton media title lines={3} label="아카이브를 불러오는 중" />{:else}<slot />{/if}
</main>
<Toaster />
<footer class="wrap">
  <span><Icon name="notebook" /> 세션노트</span><small
    >{$demo
      ? "공개 견본 · 창작 시나리오와 예시 리뷰"
      : "TRPG 시나리오 리뷰 아카이브"}</small
  >
  <nav class="site-footer-links" aria-label="사이트 안내"><a href="#/about">크레딧</a><a href="#/about?kind=bug">오류·개선 제안</a><a href="#/about?kind=takedown">게시 중단 요청</a></nav>
</footer>
