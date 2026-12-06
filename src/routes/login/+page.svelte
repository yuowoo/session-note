<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { client, demo, friendly, session, loadProfile, rpc } from "$lib/api";
  let mode = "로그인",
    email = "",
    password = "",
    nickname = "",
    code = "",
    sent = false,
    busy = false,
    err = "",
    note = "";
  function change(m: string) {
    mode = m;
    sent = false;
    err = "";
    note = "";
    code = "";
    password = "";
  }
  const naverEnabled = import.meta.env.PUBLIC_NAVER_LOGIN_ENABLED === "true";
  async function socialLogin(provider: "google" | "custom:naver"){
    busy=true;err="";
    try {
      const dest=new URLSearchParams(location.hash.split("?")[1]).get("to");
      sessionStorage.setItem("session-note-oauth-return",dest && /^\d+$/.test(dest) ? "#/scenario/"+dest : "#/me");
      const result=await client().auth.signInWithOAuth({provider,options:{redirectTo:location.origin+"/"}});
      if(result.error)throw result.error;
    }catch(e){sessionStorage.removeItem("session-note-oauth-return");err=friendly(e);busy=false}
  }
  async function submit() {
    busy = true;
    err = "";
    note = "";
    try {
      const auth = client().auth;
      let current = null;
      if (sent) {
        const res = await auth.verifyOtp({
          email,
          token: code.trim(),
          type: "email",
        });
        if (res.error) throw res.error;
        if (mode === "회원가입") {
          change("로그인");
          note = "이메일 확인을 마쳤어요. 비밀번호로 로그인해 주세요.";
          await auth.signOut({ scope: "local" });
          return;
        }
        current = res.data.session;
      } else if (mode === "회원가입") {
        const res = await auth.signUp({
          email,
          password,
          options: { data: { nickname } },
        });
        if (res.error) throw res.error;
        if (!res.data.session) {
          sent = true;
          note = "가입 확인 코드를 이메일로 보냈어요.";
          return;
        }
        current = res.data.session;
      } else {
        const res = await auth.signInWithPassword({ email, password });
        if (res.error) throw res.error;
        current = res.data.session;
      }
      session.set(current);
      await loadProfile();
      if (!(await rpc("me"))) {
        await rpc("profile_save", {
          nick: current?.user.user_metadata.nickname || nickname || "탐사자",
        });
        await loadProfile();
      }
      const to =
        new URLSearchParams(location.hash.split("?")[1]).get("to") ??
        $page.url.searchParams.get("to");
      await goto(to && /^\d+$/.test(to) ? "#/scenario/" + to : "#/me");
    } catch (e) {
      err = friendly(e);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head
  ><title>로그인 · 세션노트</title><meta
    name="robots"
    content="noindex"
  /></svelte:head
>
<section class="auth panel stack">
  <div class="kicker">SESSION NOTE ACCOUNT</div>
  <h1>{mode}</h1>
  <div class="pills">
    {#each ["로그인", "회원가입"] as m}<button
        disabled={busy}
        class:chosen={mode === m}
        on:click={() => change(m)}>{m}</button
      >{/each}
  </div>
  {#if $demo}<p class="notice">
      공개 견본 모드입니다. Supabase 연결 후 계정 기능을 사용할 수 있어요.
    </p>{/if}
  <button class="social google" disabled={busy || $demo} on:click={()=>socialLogin("google")}><img src="/login/google.png" alt="" />Google로 계속하기</button>
  {#if naverEnabled}<button class="social naver" disabled={busy || $demo} on:click={()=>socialLogin("custom:naver")}><img src="/login/naver.png" alt="" />네이버로 계속하기</button>{/if}
  {#if mode!=="로그인"}<p class="notice">현재 기본 발송 서비스는 프로젝트 팀 주소로만 인증 메일을 보내며, 프로젝트 전체에서 시간당 2통까지 발송할 수 있어요. 일반 사용자는 위의 소셜 로그인 버튼을 이용해 주세요.</p>{/if}
  <form class="stack" on:submit|preventDefault={submit}>
    <label
      >이메일<input
        type="email"
        required
        autocomplete="email"
        readonly={sent}
        bind:value={email}
      /></label
    >
    {#if sent}<label
        >이메일 일회용 코드<input
          required
          autocomplete="one-time-code"
          inputmode="numeric"
          bind:value={code}
        /></label
      ><button
        type="button"
        on:click={() => {
          sent = false;
          code = "";
          note = "";
        }}>이메일 변경 · 재요청</button
      >
    {:else}{#if mode === "회원가입"}<label
          >닉네임<input required maxlength="30" bind:value={nickname} /></label
        >{/if}<label
          >비밀번호<input
            type="password"
            required
            minlength={mode === "회원가입" ? 8 : 1}
            autocomplete={mode === "회원가입"
              ? "new-password"
              : "current-password"}
            bind:value={password}
          /></label
        >{/if}
    {#if err}<p role="alert">{err}</p>{/if}{#if note}<p role="status">
        {note}
      </p>{/if}<button class="primary" disabled={busy || $demo}
      >{busy
        ? "처리 중…"
        : sent
          ? "코드 확인"
          : mode}</button
    >
  </form>
</section>

<style>
  .social { display: flex; align-items: center; justify-content: center; gap: .65rem; min-height: 46px; font-weight: 600; }
  .social img { width: 22px; height: 22px; object-fit: contain; }
  .google { background: white; color: #1f1f1f; border-color: #747775; }
  .naver { background: #03a94d; color: #fff; border-color: #03a94d; }
  .naver img { width: 32px; height: 32px; }
</style>
