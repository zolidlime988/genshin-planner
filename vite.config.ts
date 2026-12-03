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
    host: "0.0.0.0",
    warmup: {
      clientFiles: ["./src/main.tsx"],
    },
  },
});
