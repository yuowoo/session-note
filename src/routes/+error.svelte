<script lang="ts">
  import { page } from "$app/stores";
</script>

<section class="panel stack">
  <h1>
    {$page.status === 404 ? "페이지를 찾을 수 없어요" : "페이지를 열 수 없어요"}
  </h1>
  <a class="button primary fit" href="#/">시나리오 탐색으로 돌아가기</a>
</section>
