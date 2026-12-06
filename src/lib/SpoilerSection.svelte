<script lang="ts">
  import Skeleton from "./Skeleton.svelte";
  import {rpc,friendly} from './api';
  import Markdown from './Markdown.svelte';
  export let sectionId:number;
  export let title:string;
  let open=false;
  let content:Promise<string>;
  function toggle(){
    open=!open;
    if(open)content=rpc<string|null>('open_review_section',{section_id:sectionId}).then(value=>{
      if(value===null)throw Error('리뷰가 수정되었어요. 페이지를 새로고침해 주세요.');
      return value;
    });
  }
</script>
<div class="part">
  <button type="button" aria-expanded={open} on:click={toggle}>{title} {open?'닫기':'열기'}</button>
  {#if open}{#await content}<Skeleton compact lines={3} />{:then body}<Markdown source={body} profile="section"/>{:catch e}<p role="alert">{friendly(e)}</p>{/await}{/if}
</div>
<style>.part{padding-left:.75rem;border-left:2px solid var(--line);margin:.6rem 0}</style>
