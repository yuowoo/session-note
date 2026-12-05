import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
export default defineConfig({ envPrefix: ["PUBLIC_"], plugins: [sveltekit()] });
