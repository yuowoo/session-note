<script lang="ts">
  import { parseMarkdown, type Profile } from "./markdown";
  import MarkdownNodes from "./MarkdownNodes.svelte";
  export let source: string | null | undefined;
  export let profile: Profile = "body";
  $: nodes = parseMarkdown(source, profile);
</script>

<div class="md"><MarkdownNodes {nodes} /></div>
