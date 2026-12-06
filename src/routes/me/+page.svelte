<script lang="ts">
  import WithdrawAccount from "$lib/WithdrawAccount.svelte";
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
  </section>{:else}
  <div class="panel stack">
    <h2>{$profile ? "내 프로필" : "로그인 세션"}</h2>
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
      </form>{:else}<p>회원 프로필이 없는 세션이에요. 로그아웃한 뒤 다시 로그인해 주세요.</p>{/if}<button
      class="fit"
      disabled={busy}
      on:click={() =>
        run(async () => {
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
      </p>{/each}{:catch e}<p role="alert">{friendly(e)}</p>{/await}
  <WithdrawAccount />
{/if}
{#if msg}<p role="status">{msg}</p>{/if}{#if err}<p role="alert">{err}</p>{/if}
