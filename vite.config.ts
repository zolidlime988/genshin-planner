import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { unstable_getVarsForDev } from "wrangler";

import { localSyncClock } from "./scripts/local-sync-clock.ts";
import { parseAppOrigin } from "./src/server/app-origin.ts";

function allowedHosts(mode: string) {
  const { CLOUDFLARE_ENV } = loadEnv(mode, process.cwd(), "CLOUDFLARE_ENV");
  const vars: Record<string, { value: unknown }> = unstable_getVarsForDev(
    "wrangler.jsonc", undefined, {}, CLOUDFLARE_ENV, true,
  );
  const origin = parseAppOrigin(vars.APP_ORIGIN?.value);
  return origin ? ["terminal.local", origin.hostname] : ["terminal.local"];
}

export default defineConfig(({ command, mode }) => ({
  build: {
    outDir: "dist",
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              // Keep the frequently edited screens independent of the cacheable UI libraries.
              groups: [
                { name: "react-runtime", test: /node_modules\/(?:react|react-dom|react-router|react-router-dom|scheduler)\// },
                { name: "icons", test: /node_modules\/@phosphor-icons\/react\// },
              ],
            },
          },
        },
      },
    },
  },
  optimizeDeps: {
    include: ["react", "react-dom/client"],
  },
  plugins: [react(), cloudflare(), localSyncClock()],
  server: {
    allowedHosts: command === "serve" ? allowedHosts(mode) : ["terminal.local"],
    host: "127.0.0.1",
    warmup: {
      clientFiles: ["./src/main.tsx"],
    },
  },
}));
