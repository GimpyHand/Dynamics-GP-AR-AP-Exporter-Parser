import adapter from "@sveltejs/adapter-node";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({ out: "build", precompress: true }),
    paths: {
      // Prod behind nginx: BASE_PATH=/gp-convert bun run build
      base: process.env.BASE_PATH || "",
    },
  },
};

export default config;
