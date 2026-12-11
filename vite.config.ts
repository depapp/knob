import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// One build serves both the extension side panel and the web demo.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    rollupOptions: {
      input: { panel: "index.html", background: "src/background.ts" },
      output: { entryFileNames: (chunk) => (chunk.name === "background" ? "background.js" : "assets/[name]-[hash].js") },
    },
  },
  server: { proxy: { "/api": "http://localhost:8787" } },
});
