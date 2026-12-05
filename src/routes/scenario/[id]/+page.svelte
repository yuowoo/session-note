<script lang="ts">
  import { page } from "$app/stores";
  import Scenario from "$lib/Scenario.svelte";
  import { session } from "$lib/api";
  let previousId = $session?.user.id;
  let accountChange = 0;
  $: if ($session?.user.id !== previousId) {
    // Starting an inline guest session must keep the open draft and reply target.
    if (previousId || !$session?.user.is_anonymous) accountChange++;
    previousId = $session?.user.id;
  }
</script>

{#key $page.params.id + ":" + accountChange}<Scenario
    sid={Number($page.params.id)}
  />{/key}
