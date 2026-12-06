<script lang="ts">
  import { onMount } from "svelte";
  import { cards, demo, friendly, profile, rpc } from "./api";
  import Icon from "./Icon.svelte";
  export let sid: number;
  type LikeState = {count: number; liked: boolean};
  let state: LikeState = { count: $cards.find(c => c.id === sid)?.scenario_likes ?? 0, liked: false };
  let busy = false, ready = false, loginHint = false, error = "";

  async function sync(write = false) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      const result = write
        ? await rpc<LikeState>("set_scenario_like", {s: sid, wanted: !state.liked})
        : await rpc<LikeState | null>("scenario_like_state", {s: sid});
      if (!result) throw Error("시나리오를 찾을 수 없어요.");
      state = result;
      cards.update(rows => rows.map(c => c.id === sid ? {...c, scenario_likes: result.count} : c));
      ready = true;
    } catch (e) { error = friendly(e); ready = false; }
    finally { busy = false; }
  }
  // The heart pops only when it fills, never when a like is taken back.
  let pop = false;
  async function press() {
    if (!$profile) { loginHint = true; return; }
    const wasLiked = state.liked;
    await sync(true);
    if (!wasLiked && state.liked) pop = true;
  }
  onMount(() => { if ($demo) ready = true; else void sync(); });
</script>

<div class="scenario-like">
  <button type="button" class="like-heart" class:hearted={state.liked} class:pop aria-pressed={state.liked}
    aria-label={"좋아요 " + state.count + "개" + (state.liked ? ", 누름" : "")} title="좋아요"
    disabled={busy || !ready} on:click={press} on:animationend={() => (pop = false)}>
    <Icon name="heart" size={18}/><span>좋아요 {state.count}</span>
  </button>
  {#if loginHint}<small role="status">좋아요를 남기려면 <a href={"#/login?to="+sid}>회원 로그인</a>해 주세요.</small>{/if}
  {#if error}<small role="alert">{error} <button on:click={() => sync()}>다시 불러오기</button></small>{/if}
</div>
