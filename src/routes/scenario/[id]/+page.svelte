<script lang="ts">
  import { page } from "$app/stores";
  import Scenario from "$lib/Scenario.svelte";
  import { session } from "$lib/api";
</script>

{#key $page.params.id + ":" + ($session?.user.id ?? "")}<Scenario
    sid={Number($page.params.id)}
  />{/key}
