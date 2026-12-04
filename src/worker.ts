import { Hono } from "hono";

import { createApiApp } from "./server/api/app";
import { r2AssetStore } from "./server/assets/store";
import { resolveIdentity } from "./server/auth";
import { createD1Store } from "./server/db/store";

import { d1MasterDB } from "./server/master-sync/db";
import { launchSync, syncHistory } from "./server/master-sync/runs";
import { masterCron, type SyncRun } from "./shared/master-sync";

function start(env: Env, trigger: SyncRun["trigger"], slot?: number) {
  return launchSync(d1MasterDB(env.RESIN_DB), (id) => env.LUNARIS_SYNC.create({ id, params: { runId: id } }), trigger, slot);
}

// Vite may replace the local emulator while a step is running. In Miniflare,
// creating the same instance reattaches it to its persisted step journal.
let attachedLocalRun: string | null = null;
async function history(env: Env, cursor: string | null) {
  const page = await syncHistory(d1MasterDB(env.RESIN_DB),cursor);
  const run = page.active;
  if (env.APP_ENV === "development" && run && run.origin !== "cli" && run.id !== attachedLocalRun) {
    attachedLocalRun = run.id;
    try { await env.LUNARIS_SYNC.create({ id: run.id, params: { runId: run.id } }); }
    catch { attachedLocalRun = null; }
  }
  return page;
}

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (context) => context.json({ status: "ok" }));
app.all("/api/*", async (context) => {
  const api = createApiApp({
    store: createD1Store(context.env.RESIN_DB),
    ...(context.env.RESIN_ASSETS ? { assets: r2AssetStore(context.env.RESIN_ASSETS) } : {}),
    masterSync: { history: (cursor) => history(context.env, cursor), start: () => start(context.env, "manual") },
    identity: (request) => resolveIdentity(request, context.env),
  });
  return api.fetch(context.req.raw, context.env, context.executionCtx);
});

export default {
  scheduled(event, env, ctx) {
    if (event.cron === masterCron) ctx.waitUntil(start(env, "scheduled", event.scheduledTime));
  },
  fetch(request, env, executionContext) {
    return app.fetch(request, env, executionContext);
  },
} satisfies ExportedHandler<Env>;
