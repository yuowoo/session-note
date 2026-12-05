<script lang="ts">
  import Captcha from "./Captcha.svelte";
  import { siteKey } from "./turnstile";
  import { startGuest, session, demo, friendly } from "./api";
  export let sid: number;
  let challenge = false, busy = false, error = "";
  async function start(token: string) {
    if (!token || busy) return;
    busy = true;
    try {
      session.set(await startGuest(token));
    } catch (e) { error = friendly(e); challenge = false; }
    finally { busy = false; }
  }
</script>
<div class="notice">
  <p>비회원 글은 이 브라우저에서 수정·삭제할 수 있어요. 로그아웃하거나 브라우저 데이터를 지우거나 기기를 바꾸면 권한을 잃을 수 있어요.</p>
  <a href={"#/login?to="+sid}>회원 로그인</a>
  <button type="button" disabled={busy || $demo} on:click={() => {
    error = ""; if (siteKey) challenge = !challenge; else error = "비회원 작성 준비 중이에요.";
  }}>{busy ? "연결 중…" : challenge ? "취소" : "비회원으로 작성"}</button>
  {#if challenge}<Captcha verified={start}/>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</div>
