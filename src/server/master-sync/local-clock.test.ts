// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { type ViteDevServer } from "vite";
import { localSyncClock } from "../../../scripts/local-sync-clock";
import { masterCron } from "../../shared/master-sync";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it("fires a scheduled Worker event while Vite is open and stops when the server closes", async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-03T00:16:59.000Z"));
  const fetcher=vi.fn<(url: URL, init?: RequestInit) => Promise<Response>>(() => Promise.resolve(Response.json({outcome:"ok"}))); vi.stubGlobal("fetch",fetcher);
  const http = Object.assign(new EventEmitter(),{address:()=>({port:5173})});
  const setup = localSyncClock().configureServer;
  if (typeof setup !== "function") throw new Error("Missing Vite hook");
  // Vite hooks may use a plugin context. This one only reads the dev server.
  const apply = setup as (server: ViteDevServer) => unknown;
  apply({httpServer:http,config:{logger:{warn:vi.fn()}}} as unknown as ViteDevServer);
  http.emit("listening");
  await vi.advanceTimersByTimeAsync(999); expect(fetcher).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url]=fetcher.mock.calls[0]!;
  expect(url.pathname).toBe("/cdn-cgi/handler/scheduled");
  expect(url.searchParams.get("cron")).toBe(masterCron);
  expect(url.searchParams.get("time")).toBe(String(Date.parse("2026-12-03T00:17:00Z")));
  await vi.advanceTimersByTimeAsync(6 * 3_600_000); expect(fetcher).toHaveBeenCalledTimes(2);
  http.emit("close"); await vi.advanceTimersByTimeAsync(6 * 3_600_000); expect(fetcher).toHaveBeenCalledTimes(2);
});
