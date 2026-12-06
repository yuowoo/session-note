<script lang="ts">
  import Skeleton from "$lib/Skeleton.svelte";
  import { tick } from "svelte";
  import { afterNavigate } from "$app/navigation";
  import { cards, demo, friendly, profile, rpc } from "$lib/api";
  import { date } from "$lib/model";
  import { toast } from "$lib/toast";
  import Markdown from "$lib/Markdown.svelte";
  import RichEditor from "$lib/RichEditor.svelte";
  import fallback from "$lib/about-default.md?raw";

  // The page text lives in the database so admins can edit it here; the demo build shows the bundled default.
  type Page = { body: string; updated_at: string | null; can_undo: boolean };
  let page: Page | null = null, loadErr = "";
  let editing = false, draft = "", saving = false, editErr = "";
  async function load() {
    loadErr = "";
    if ($demo) { page = { body: fallback, updated_at: null, can_undo: false }; return; }
    try { page = await rpc<Page | null>("site_page", { slug_in: "about" }) ?? { body: fallback, updated_at: null, can_undo: false }; }
    catch (e) { loadErr = friendly(e); page = { body: fallback, updated_at: null, can_undo: false }; }
  }
  // Loads once, and again when admin status changes (only admins are told whether undo is possible).
  let loadedFor: boolean | null = null;
  $: if ((!!$profile?.admin) !== loadedFor) { loadedFor = !!$profile?.admin; void load(); }

  function edit() { draft = page?.body ?? ""; editErr = ""; editing = true; }
  async function save() {
    if (saving || !draft.trim()) return;
    saving = true; editErr = "";
    try {
      page = await rpc<Page>("admin_save_site_page", { slug_in: "about", body_in: draft });
      editing = false;
      toast("안내 글을 저장했어요.");
    } catch (e) { editErr = friendly(e); }
    finally { saving = false; }
  }
  async function undo() {
    if (saving || !confirm("직전에 저장한 내용으로 되돌릴까요?")) return;
    saving = true;
    try { page = await rpc<Page>("admin_undo_site_page", { slug_in: "about" }); toast("직전 내용으로 되돌렸어요."); }
    catch (e) { toast(friendly(e)); }
    finally { saving = false; }
  }

  // Inquiry form: anyone may send one; members get the answer as a notification.
  const kinds = [["bug", "오류·개선 제안"], ["takedown", "게시 중단 요청"], ["other", "기타"]] as const;
  let kind: (typeof kinds)[number][0] = "bug", sid = "", body = "", contact = "", sending = false, sendErr = "";
  // Footer links ask for a kind (#/about?kind=takedown): pick it and bring the form into view.
  // With hash routing the query sits inside the hash. This runs after SvelteKit's own scroll reset.
  afterNavigate(() => { const k = new URLSearchParams(location.hash.split("?")[1] ?? "").get("kind"); if (k) void pick(k); });
  async function pick(k: string) {
    const found = kinds.find(([key]) => key === k);
    if (!found) return;
    kind = found[0];
    await tick();
    document.getElementById("inquiry")?.scrollIntoView({ block: "start" });
  }
  $: scenarios = [...$cards].sort((a, b) => a.title.localeCompare(b.title, "ko"));
  $: placeholder = kind === "takedown"
    ? "시나리오 이름, 권리자임을 알 수 있는 정보, 원하시는 조치(전체 삭제, 일부 숨김 등)를 적어 주세요."
    : kind === "bug" ? "어떤 화면에서 어떤 문제가 있었는지, 또는 바뀌었으면 하는 점을 적어 주세요." : "하고 싶은 이야기를 자유롭게 적어 주세요.";
  async function send() {
    if (sending) return;
    sendErr = "";
    if (body.trim().length < 10) { sendErr = "내용을 10자 이상 적어 주세요."; return; }
    if ($demo) { sendErr = "데모 모드에서는 제보를 보낼 수 없어요."; return; }
    sending = true;
    try {
      await rpc("submit_inquiry", { kind_in: kind, sid_in: sid ? Number(sid) : null, body_in: body, contact_in: contact || null });
      body = ""; contact = ""; sid = "";
      toast("제보가 접수됐어요. 고마워요!");
    } catch (e) { sendErr = friendly(e); }
    finally { sending = false; }
  }
</script>

<svelte:head><title>크레딧 · 세션노트</title></svelte:head>
<div class="sectionhead pagehead">
  <div>
    <div class="kicker">SESSION NOTE</div>
    <h1>크레딧</h1>
  </div>
</div>

<article class="panel about-page">
  {#if $profile?.admin && page && !editing}<div class="about-admin">
    {#if page.can_undo}<button type="button" disabled={saving} on:click={undo}>되돌리기</button>{/if}
    <button type="button" class="primary" on:click={edit}>수정</button>
  </div>{/if}
  {#if editing}
    <RichEditor mode="page" label="크레딧 안내 글" bind:body={draft} />
    {#if editErr}<p role="alert">{editErr}</p>{/if}
    <div class="actions">
      <button type="button" disabled={saving} on:click={() => (editing = false)}>취소</button>
      <button type="button" class="primary" disabled={saving || !draft.trim()} on:click={save}>{saving ? "저장 중…" : "저장"}</button>
    </div>
  {:else if page}
    <Markdown source={page.body} />
    {#if page.updated_at}<p class="muted about-updated">마지막 수정 · {date(page.updated_at)}</p>{/if}
  {:else}<Skeleton title lines={5} />{/if}
  {#if loadErr}<p class="muted" role="status">최신 안내 글을 불러오지 못해 기본 안내를 보여 드려요.</p>{/if}
</article>

<section class="panel stack inquiry-form" id="inquiry">
  <div>
    <div class="kicker">CONTACT</div>
    <h2>제보하기</h2>
    <p class="muted">오류·개선 제안과 게시 중단 요청을 여기에서 받아요. 보내 주신 내용은 관리자만 볼 수 있어요.</p>
  </div>
  <form class="stack" on:submit|preventDefault={send}>
    <div class="segmented" role="group" aria-label="제보 종류">{#each kinds as [key, label]}<button type="button" aria-pressed={kind === key} on:click={() => (kind = key)}>{label}</button>{/each}</div>
    <label><span>관련 시나리오 <small class="muted">(선택)</small></span>
      <select bind:value={sid}><option value="">선택 안 함</option>{#each scenarios as c (c.id)}<option value={String(c.id)}>{c.title}</option>{/each}</select>
    </label>
    <label>내용
      <textarea bind:value={body} rows="5" maxlength="2000" required {placeholder}></textarea>
      <small class="muted inquiry-count">{body.trim().length} / 2000</small>
    </label>
    <label><span>회신받을 연락처 <small class="muted">(선택)</small></span>
      <input type="text" bind:value={contact} maxlength="200" placeholder="이메일 등 · 답변이 필요할 때만 적어 주세요" autocomplete="email">
      <small class="muted">관리자만 볼 수 있고, 처리가 끝나면 지워요.{#if $profile} 회원이라면 답변을 마이페이지 알림으로도 알려 드려요.{/if}</small>
    </label>
    {#if sendErr}<p role="alert">{sendErr}</p>{/if}
    <div class="actions"><button class="primary" disabled={sending}>{sending ? "보내는 중…" : "제보 보내기"}</button></div>
  </form>
</section>
