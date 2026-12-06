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
  onMount(() => { if ($demo) ready = true; else void sync(); });
</script>

<button type="button" class="reaction" class:hearted={state.liked} aria-pressed={state.liked}
  disabled={busy || !ready} on:click={() => { if ($profile) void sync(true); else loginHint = true; }}>
  <Icon name="heart" size={17}/> 좋아요 {state.count}
</button>
{#if loginHint}<small role="status">좋아요를 남기려면 <a href={"#/login?to="+sid}>회원 로그인</a>해 주세요.</small>{/if}
{#if error}<small role="alert">{error} <button on:click={() => sync()}>다시 불러오기</button></small>{/if}
