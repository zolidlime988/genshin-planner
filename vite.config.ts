import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { localSyncClock } from "./scripts/local-sync-clock.ts";

export default defineConfig({
  build: {
    outDir: "dist",
  },
  optimizeDeps: {
    include: ["react", "react-dom/client"],
  },
  plugins: [react(), cloudflare(), localSyncClock()],
  server: {
    allowedHosts: ["terminal.local"],
    host: "127.0.0.1",
    warmup: {
      clientFiles: ["./src/main.tsx"],
    },
  },
});
