<script lang="ts">
  import RatingInput from "./RatingInput.svelte";
  import RichEditor from "./RichEditor.svelte";
  import { charCount, draftProblem, TITLE_MAX, BODY_MAX, SECTION_MAX } from "./markdown";
  import { createEventDispatcher } from "svelte";
  import { detail, rpc, demo, profile, refreshCards, friendly, guestDenied } from "./api";
  import type { Detail, Review, SectionDraft } from "./model";
  import {reviewRole, reviewArgs} from "./model";
  export let data: Detail;
  export let review: Review | null = null;
  export let initialSections:SectionDraft[]=[];
  // 비회원 글 수정: Scenario에서 guest_check_review로 확인한 비밀번호
  export let guestPassword = "";
  $: asGuest = review ? review.guest : !$profile;
  // trap은 honeypot. 사람은 볼 수 없는 칸이라 값이 있으면 자동 입력으로 봅니다.
  let password = "", trap = "";
  const openedAt = Date.now(), minWriteMs = 5000;
  // 부분 스포일러는 편집기 본문 안의 스포일러 블록입니다. 블록 내용은 sections·titles로, body에는 [[spoiler]] 마커만 남습니다.
  let sections:SectionDraft[]=initialSections.map(section=>({...section}));
  const count=(v:number)=>v.toLocaleString("ko-KR");
  let overall = review?.rating ?? undefined;
  let handout:number|null=review?.ho??null;
  $: allowHo=data.card.ho_scope ? !['unknown','none'].includes(data.card.ho_scope) : data.card.tags.includes('은닉 HO');
  const dispatch = createEventDispatcher();
  let nick = review?.nickname ?? $profile?.nickname ?? "",
    role = review?.role ?? "PL",
    heading = review?.title ?? "",
    content = review?.body ?? "",
    hidden = review?.spoiler ?? false,
    points: Record<string, number> = { ...review?.points },
    tags: number[] = [...(review?.tags ?? [])],
    busy = false,
    error = "";
  function guestBlock() {
    if (trap) return "저장하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.";
    const wait = minWriteMs - (Date.now() - openedAt);
    if (wait > 0) return `작성 시간이 너무 짧아요. ${Math.ceil(wait / 1000)}초 뒤에 다시 저장해 주세요.`;
    if (!review && new TextEncoder().encode(password).length > 72)
      return "비밀번호는 72바이트 이하로 입력해 주세요. 한글은 약 24자까지예요.";
    return "";
  }
  async function submit() {
    error = draftProblem({ title: heading, body: content, sections }) || (asGuest ? guestBlock() : "");
    if (error) return;
    busy = true;
    try {
      const activePoints = Object.fromEntries(
        data.criteria.filter(k => !k.kp_only || role === "KP")
          .filter((k) => points[k.id] != null)
          .map((k) => [k.id, points[k.id]]),
      );
      const args = reviewArgs({
        sid: data.card.id,
        rid: review?.id ?? null,
        nick,
        role,
        title: heading,
        body: content,
        hidden,
        points: { ...activePoints, overall },
        handout: allowHo ? handout : null,
        sections,
        tags,
      });
      if (asGuest) {
        const saved = await rpc<number | null>("guest_save_review", { ...args, pw: review ? guestPassword : password });
        // null은 비밀번호 오류·글 없음. 요청 제한은 예외로 와서 아래 catch에서 다른 문구로 안내합니다.
        if (saved == null) { error = guestDenied; return; }
      } else await rpc("save_titled_review", args);
      dispatch("saved");
      await refreshCards();
    } catch (e) {
      error = friendly(e);
    } finally {
      busy = false;
    }
  }
</script>

<form class="panel stack" on:submit|preventDefault={submit}>
  <h2>{review ? "리뷰 수정" : "리뷰 작성"}</h2>
  {#if $demo}<p class="notice">공개 견본에서는 작성 양식을 살펴볼 수 있어요.</p>
  {:else if asGuest && review}<p class="notice">비회원 리뷰를 수정하고 있어요.</p>
  {:else if asGuest}<p class="notice">
      비회원으로 작성해요. 닉네임과 비밀번호로 나중에 수정·삭제할 수 있어요. 회원으로 쓰려면
      <a href={"#/login?to=" + data.card.id}>로그인</a>해 주세요.
    </p>{/if}
  <div class="formgrid">
    <label>닉네임<input required maxlength="30" bind:value={nick} /></label
    ><label
      >플레이 역할<select bind:value={role}
        ><option value="PL">PL · 플레이어</option><option value="KP"
          >GM · 진행자</option
        ></select
      ></label
    >
  </div>
  {#if asGuest && !review}<label>비밀번호 · 수정·삭제용, 4자 이상<input type="password" required minlength="4" autocomplete="new-password" bind:value={password} /></label>{/if}
  {#if asGuest}<div aria-hidden="true" style="position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden">
      <label>웹사이트<input name="website" tabindex="-1" autocomplete="off" bind:value={trap} /></label>
    </div>{/if}
  {#if allowHo}<label>{role==="KP"?"GMPC 참여 HO":"참여 HO"}<select bind:value={handout}><option value={null}>선택하지 않음</option>{#each Array.from({length:data.card.players},(_,i)=>i+1) as n}<option value={n}>{reviewRole(role,n)}</option>{/each}</select></label>{/if}
  <RatingInput name="overall" title="전체 만족도 · 필수" description="이번 플레이에 전반적으로 얼마나 만족했나요?" required bind:value={overall} />
  <fieldset class="detail-inputs">
    <legend>세부 평가 · 선택</legend>
    <div class="formgrid">
      {#each data.criteria.filter(k => !k.kp_only || role === "KP") as k (k.id)}
        <RatingInput
          name={"criterion-" + k.id}
          title={k.label}
          description={k.description}
          bind:value={points[k.id]}
        />
      {/each}
    </div>
  </fieldset>
  <div class="rich-field">
    <span class="rich-label">{hidden ? "후기 제목과 본문" : "후기 제목과 공개 후기"}</span>
    <RichEditor mode="review" label={(hidden ? "후기 제목과 본문" : "후기 제목과 공개 후기") + ". 첫 줄이 제목이에요."}
      bind:title={heading} bind:body={content} bind:sections />
    <small class="rich-count" aria-live="polite">첫 줄이 제목이에요.
      <span class:over={charCount(heading) > TITLE_MAX}>제목 {count(charCount(heading))}/{TITLE_MAX}</span> ·
      <span class:over={charCount(content) > BODY_MAX}>본문 {count(charCount(content))}/{count(BODY_MAX)}</span>
      · 굵게·목록 같은 서식 기호도 글자 수에 포함돼요.
      {#if sections.length}<br /><span class:over={sections.length > SECTION_MAX}>스포일러 블록 {sections.length}/{SECTION_MAX}</span>
        {#each sections as section, i}{#if charCount(section.body) > BODY_MAX} · <span class="over">스포일러 {i + 1} 내용 {count(charCount(section.body))}/{count(BODY_MAX)}</span>{/if}{/each}{/if}</small>
    <small class="muted">툴바의 ‘스포일러’로 본문 중간에 접히는 스포일러 블록을 넣을 수 있어요. 블록 내용은 독자가 펼칠 때만 불러와요.</small>
  </div>
  <label class="check"
    ><input type="checkbox" bind:checked={hidden} />제목과 후기 본문도 스포일러로 숨기기</label
  >
  <fieldset>
    <legend>리뷰 키워드 · 복수 선택</legend
    >
    <div class="pills">
      {#each data.keywords.filter(k => k.selectable || review?.tags.includes(k.id)) as k}
        <label class:chosen={tags.includes(k.id)} class="tagcheck">
          <input type="checkbox" bind:group={tags} value={k.id} />
          {k.icon} {k.label}{k.personal ? " · 개인" : ""}{k.selectable ? "" : " · 삭제됨"}
        </label>
      {/each}
    </div>
    {#if $profile}<a href="#/me" target="_blank" rel="noreferrer">내 태그 관리 (새 창)</a>
      <button type="button" on:click={async () => {
        try { data = await detail(data.card.id); } catch (e) { error = friendly(e); }
      }}>태그 새로고침</button>{/if}
  </fieldset>
  {#if error}<p role="alert">{error}</p>{/if}
  <div class="actions">
    <button type="button" on:click={() => dispatch("cancel")}>취소</button
    ><button class="primary" disabled={busy || $demo}
      >{busy ? "저장 중…" : "리뷰 저장"}</button
    >
  </div>
</form>
