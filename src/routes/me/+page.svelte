<script lang="ts">
  import TagManager from "$lib/TagManager.svelte";
  import { goto } from "$app/navigation";
  import {
    session,
    profile,
    cards,
    reviews,
    client,
    rpc,
    loadProfile,
    friendly,
  } from "$lib/api";
  import { reviewRole, type Review } from "$lib/model";
  let nick = "",
    msg = "",
    err = "",
    busy = false;
  let task: Promise<Review[]>;
  $: task = $session ? reviews(null, true) : Promise.resolve([]);
  $: nick = $profile?.nickname ?? "";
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
</script>

<svelte:head
  ><title>내 리뷰 · 세션노트</title><meta
    name="robots"
    content="noindex,nofollow"
  /></svelte:head
>
<div class="sectionhead">
  <div>
    <div class="kicker">MY ARCHIVE</div>
    <h1>내 리뷰</h1>
  </div>
</div>
{#if !$session}<section class="panel stack">
    <h2>내가 남긴 플레이 기록</h2>
    <p>회원은 로그인해 주세요. 비회원 리뷰는 작성한 브라우저에서 확인할 수 있어요.</p>
    <a class="button primary fit" href="#/login">회원 로그인</a>
  </section>{:else}
  <div class="panel stack">
    <h2>{$profile ? "내 프로필" : "비회원 세션"}</h2>
    {#if $profile}<form
        class="inlineform"
        on:submit|preventDefault={() =>
          run(async () => {
            await rpc("profile_save", { nick });
            await loadProfile();
            msg = "프로필을 저장했어요.";
          })}
      >
        <label>닉네임<input required maxlength="30" bind:value={nick} /></label
        ><button disabled={busy}>저장</button>
      </form>{:else}<a href="#/login">회원 로그인</a>{/if}<button
      class="fit"
      disabled={busy}
      on:click={() =>
        run(async () => {
          if ($session?.user.is_anonymous && !confirm("로그아웃하면 이 비회원 세션의 글을 다시 관리할 수 없어요. 로그아웃할까요?")) return;
          const res = await client().auth.signOut({ scope: "local" });
          if (res.error) throw res.error;
          session.set(null);
          profile.set(null);
          await goto("#/");
        })}>로그아웃</button
    >
  </div>
  {#if $profile}{#key $session.user.id}<TagManager />{/key}{/if}
  {#await task}<p>리뷰를 불러오는 중…</p>{:then rows}{#each rows as r}<article
        class="entry"
      >
        <small>{$cards.find((c) => c.id === r.sid)?.title} · {reviewRole(r.role,r.ho)}</small>
        <h3>{r.spoiler ? "스포일러 리뷰" : r.title}</h3>
        <a href={"#/scenario/" + r.sid}>리뷰 보기 · 수정 및 삭제</a>
      </article>{:else}<p class="empty">
        아직 작성한 리뷰가 없어요.
      </p>{/each}{:catch e}<p role="alert">{friendly(e)}</p>{/await}{/if}
{#if msg}<p role="status">{msg}</p>{/if}{#if err}<p role="alert">{err}</p>{/if}
