<script lang="ts">
  // 허용 목록 노드만 고정된 태그로 그립니다. 글자는 항상 텍스트 보간이며 {@html}을 쓰지 않습니다.
  import type { MdNode } from "./markdown";
  import Self from "./MarkdownNodes.svelte";
  export let nodes: MdNode[];
</script>

{#each nodes as n}{#if n.t === "text"}{n.v}{:else if n.t === "br"}<br />{:else if n.t === "hr"}<hr />{:else if n.t === "p"}<p><Self nodes={n.c} /></p>{:else if n.t === "h"}<h4><Self nodes={n.c} /></h4>{:else if n.t === "quote"}<blockquote><Self nodes={n.c} /></blockquote>{:else if n.t === "ul"}<ul><Self nodes={n.c} /></ul>{:else if n.t === "ol"}<ol start={n.start}><Self nodes={n.c} /></ol>{:else if n.t === "li"}<li><Self nodes={n.c} /></li>{:else if n.t === "strong"}<strong><Self nodes={n.c} /></strong>{:else if n.t === "em"}<em><Self nodes={n.c} /></em>{:else if n.t === "del"}<del><Self nodes={n.c} /></del>{/if}{/each}
