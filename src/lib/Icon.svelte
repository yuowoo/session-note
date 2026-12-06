<script lang="ts">
  export let name: string;
  export let size = 18;
  const paths: Record<string, string> = {
    link: "M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2",
    heart: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z",
    comment: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5 11 11 0 0 1-4.5-1L3 21l1.5-5A8.5 8.5 0 1 1 21 11.5Z",
    arrowRight: "M4 12h16m-7-7 7 7-7 7",
    search: "M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5",
    book: "M3 4c4-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-2-2-5-3-9-2ZM12 6v15",
    users:
      "M12 10a3.5 3.5 0 1 0-7 0 3.5 3.5 0 0 0 7 0ZM2 21v-2a6.5 6.5 0 0 1 13 0v2M16 6a3.5 3.5 0 0 1 0 7m1 2a5 5 0 0 1 5 5",
    clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v6l4 2",
    user: "M15.5 8a3.5 3.5 0 1 0-7 0 3.5 3.5 0 0 0 7 0ZM4 21v-2a8 8 0 1 1 16 0v2",
    filter: "M3 7h5m4 0h9M3 17h10m4 0h4M8 4v6m9 4v6",
    star: "m12 2 2.9 6.1 6.7 1-4.8 4.7 1.1 6.7-5.9-3.2-5.9 3.2 1.1-6.7-4.8-4.7 6.7-1Z",
    spark: "m12 2 2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8Z",
    lock: "M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3",
    pen: "m4 15 12-12 5 5L9 20l-6 1ZM14 5l5 5",
    chevron: "m9 5 7 7-7 7",
    refresh: "M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5",
    notebook: "M6 2.5h13a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM8 3v18M12 3v8l2.5-2 2.5 2V3",
  };
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={name === "star" ? "currentColor" : "none"}
  stroke="currentColor"
  stroke-width="1.55"
  stroke-linejoin="round"
  stroke-linecap="round"
  aria-hidden="true"><path d={paths[name]} /></svg
>
