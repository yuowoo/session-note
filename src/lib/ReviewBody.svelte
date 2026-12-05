<script lang="ts">
  // 리뷰 본문과 부분 스포일러를 함께 그립니다. [[spoiler]] 마커 자리에 섹션 버튼을 놓고, 남는 섹션은 끝에 붙입니다(layoutReview).
  // 섹션 원문은 SpoilerSection이 펼칠 때만 open_review_section으로 가져옵니다.
  import Markdown from "./Markdown.svelte";
  import SpoilerSection from "./SpoilerSection.svelte";
  import { layoutReview } from "./markdown";
  export let body: string | null | undefined;
  export let sectionIds: number[] = [];
  export let sectionTitles: (string | null)[] | null | undefined = undefined;
  $: parts = layoutReview(body ?? "", sectionIds.length);
</script>

{#each parts as part (part.kind === "spoiler" ? "s" + sectionIds[part.index] : part.key)}
  {#if part.kind === "md"}<Markdown source={part.source} />
  {:else}<SpoilerSection sectionId={sectionIds[part.index]} title={sectionTitles?.[part.index] || "스포일러 " + (part.index + 1)} />{/if}
{/each}
