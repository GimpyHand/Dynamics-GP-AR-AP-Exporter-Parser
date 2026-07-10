import tailwindcss from "@tailwindcss/vite";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), sveltekit()],
  server: {
    port: 4280,
    host: "0.0.0.0",
    strictPort: true,
  },
  ssr: {
    // Keep pdfjs external so GlobalWorkerOptions + worker file resolve on Bun/Node
    external: ["pdfjs-dist"],
  },
  optimizeDeps: {
    exclude: ["pdfjs-dist"],
  },
});
