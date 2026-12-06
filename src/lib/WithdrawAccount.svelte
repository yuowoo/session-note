<script lang="ts">
  import { onMount } from "svelte";
  import { client, session, profile, rpc, friendly } from "./api";
  import { pendingWithdrawal, pendingKey, completed } from "./withdrawal";
  let dialog: HTMLDialogElement, busy = false, error = "";
  let pending: ReturnType<typeof pendingWithdrawal> = null;
  $: providers = ($session?.user.identities ?? []).map(i => i.provider)
    .filter((p): p is "google" | "custom:naver" => p === "google" || p === "custom:naver");
  async function cancel() {
    if (pending && pending.owner === $session?.user.id) {
      busy = true;
      try { await rpc("cancel_withdrawal", {ticket: pending.ticket}); }
      catch (e) { error = friendly(e); return; }
      finally { busy = false; }
    }
    sessionStorage.removeItem(pendingKey);
    password = ""; pending = null;
    error = "";
    dialog.close();
  }
  onMount(() => {
    pending = pendingWithdrawal();
    if (pending) {
      dialog.showModal();
      if (pending.owner !== $session?.user.id) error = "처음 요청한 계정과 달라요. 취소 후 다시 시작해 주세요.";
    }
  });
  async function authenticate(provider: "google" | "custom:naver") {
    busy = true; error = "";
    try {
      const ticket = await rpc<string>("begin_withdrawal");
      sessionStorage.setItem(pendingKey, JSON.stringify({ticket, owner: $session?.user.id}));
      sessionStorage.setItem("session-note-oauth-return", "#/me");
      const {error: authError} = await client().auth.signInWithOAuth({provider, options: {
        redirectTo: location.origin + "/", queryParams: provider === "google" ? { prompt:"select_account" } : { auth_type:"reauthenticate" }
      }});
      if (authError) throw authError;
    } catch(e) { sessionStorage.removeItem(pendingKey); error = friendly(e); busy = false; }
  }
  let password = "";
  let nickInput = "";
  $: nickOk = !!$profile && nickInput.trim().toLowerCase() === $profile.nickname.trim().toLowerCase();
  async function authenticatePassword() {
    const user = $session?.user;
    if (!user?.email || !nickOk || !password || busy) return;
    busy = true; error = "";
    let ticket = "";
    try {
      ticket = await rpc<string>("begin_withdrawal");
      const result = await client().auth.signInWithPassword({email: user.email, password});
      if (result.error) throw result.error;
      if (result.data.user.id !== user.id) throw Error("처음 요청한 계정과 달라요.");
      pending = {ticket, owner: user.id, nick: nickInput.trim()};
      sessionStorage.setItem(pendingKey, JSON.stringify(pending));
    } catch(e) {
      if (ticket) await rpc("cancel_withdrawal", {ticket}).catch(() => {});
      error = friendly(e);
    } finally { password = ""; busy = false; }
  }
  async function finish() {
    if (!pending || pending.owner !== $session?.user.id || busy) return;
    busy = true; error = "";
    try {
      try { if (pending.nick) await rpc("finish_withdrawal_by_nickname", {ticket: pending.ticket, nick:pending.nick});
        else await rpc("finish_withdrawal", { ticket: pending.ticket }); }
      catch(e) { if (!await completed(pending.ticket)) throw e; }
      // Layout reconciles the receipt before reading the old local session.
      location.replace(location.origin + "/");
    } catch(e) { error = friendly(e); busy = false; }
  }
</script>
<section class="stack withdraw-section">
  <h3>회원 탈퇴</h3>
  <p class="muted">탈퇴해도 남긴 리뷰와 댓글은 ‘탈퇴한 사용자’로 남아요. 자세한 내용은 다음 화면에서 확인할 수 있어요.</p>
  <button class="fit" on:click={() => { nickInput = ""; password = ""; error = ""; dialog.showModal(); }}>회원 탈퇴</button>
</section>
<dialog bind:this={dialog} aria-labelledby="withdraw-title" on:cancel={e => { e.preventDefault(); if (!busy) cancel(); }}>
  <div class="stack">
    <h2 id="withdraw-title">세션노트 회원 탈퇴</h2>
    <p>계정과 프로필, 누른 좋아요, 완주자 방 입장 권한이 삭제됩니다. Google·네이버 계정은 계속 사용할 수 있어요.</p>
    <p>남겨 둔 리뷰·댓글·대댓글과 완주자 방 글은 ‘탈퇴한 사용자’로 표시됩니다. 별점과 태그도 남으며, 재가입해도 이전 글을 수정하거나 삭제할 수 없어요. 직접 지우고 싶은 글이 있다면 취소하고 먼저 정리해 주세요.</p>
    {#if !pending && !providers.length && $profile}<label><span>확인을 위해 닉네임 <b>{$profile.nickname}</b>을(를) 입력해 주세요</span>
      <input autocomplete="off" bind:value={nickInput} /></label>
      <label>현재 비밀번호<input type="password" autocomplete="current-password" bind:value={password}
        on:keydown={e => { if (e.key === "Enter") authenticatePassword(); }} /></label>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="actions">
      <button disabled={busy} on:click={cancel}>취소</button>
      {#if pending}
        <button class="primary" disabled={busy || pending.owner !== $session?.user.id} on:click={finish}>{busy ? "처리 중…" : "확인하고 회원 탈퇴"}</button>
      {:else if !providers.length}
        <button class="danger" disabled={busy || !nickOk || !password} on:click={authenticatePassword}>{busy ? "확인 중…" : "비밀번호 확인"}</button>
      {:else}
        {#each providers as p}<button disabled={busy} on:click={() => authenticate(p)}>{p === "google" ? "Google" : "네이버"}로 본인 확인</button>{/each}
      {/if}
    </div>
  </div>
</dialog>
<style>
  dialog { width: min(30rem, calc(100% - 2rem)); border: 1px solid var(--line); border-radius: .65rem; background: var(--paper); color: var(--ink); }
  dialog::backdrop { background: #28263a66; }
  p, h2 { margin: 0; }
  .actions { flex-wrap: wrap; }
  .withdraw-section h3 { margin: 0; font-size: 1rem; }
  .danger { background: var(--danger); border-color: var(--danger); color: #fff; }
  .danger:disabled { opacity: .45; }
</style>
