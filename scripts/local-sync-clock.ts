import type { Plugin } from "vite";
import { masterCron, nextSyncTime } from "../src/shared/master-sync.ts";

// Vite's local Worker exposes scheduled events for testing but has no clock.
// Use its loopback-only emulator route while the dev server is listening.
export function localSyncClock(): Plugin {
  return { name: "resin-runway-local-sync-clock", apply: "serve", configureServer(server) {
    const http = server.httpServer;
    if (!http) return;
    let closed = false, timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (closed) return;
      const slot = Date.parse(nextSyncTime(Date.now()));
      const dispatch = async () => {
        const address = http.address();
        if (address && typeof address !== "string") {
          try {
            const url = new URL(`http://127.0.0.1:${address.port}/cdn-cgi/handler/scheduled`);
            url.search = new URLSearchParams({ cron: masterCron, time: String(slot), format: "json" }).toString();
            const response = await fetch(url,{ redirect: "error", signal: AbortSignal.timeout(30_000) });
            const result: { outcome?: string } = await response.json();
            if (!response.ok || result.outcome !== "ok") throw new Error("Unsuccessful scheduled invocation");
          } catch { server.config.logger.warn("[master sync] Could not dispatch this local scheduled check."); }
        }
        schedule();
      };
      timer = setTimeout(() => { void dispatch(); }, Math.max(1, slot - Date.now()));
      timer.unref();
    };
    http.once("listening",schedule);
    http.once("close",() => { closed = true; clearTimeout(timer); });
  } };
}
