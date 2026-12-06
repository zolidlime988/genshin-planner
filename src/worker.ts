import { bodyLimit } from "hono/body-limit";
import { backupLimit } from "./shared/backup";
import { exportBackup, restoreBackup } from "./server/db/backup";
import { serveBriefIcon, servePortrait } from "./server/brief-icons";
import { briefCron, dispatchBriefs, notifications, notificationAction, webhook } from "./server/notifications";
import { Hono } from "hono";

import { createApiApp } from "./server/api/app";
import { r2AssetStore } from "./server/assets/store";
import { type LineConfig, authRoute, errorResponse, resolveIdentity } from "./server/auth";
import { createD1Store } from "./server/db/store";

import { d1MasterDB } from "./server/master-sync/db";
import { launchSync, syncHistory } from "./server/master-sync/runs";
import { masterCron, type SyncRun } from "./shared/master-sync";

function start(env: Env, trigger: SyncRun["trigger"], slot?: number) {
  return launchSync(
    d1MasterDB(env.RESIN_DB),
    (id) => env.LUNARIS_SYNC.create({ id, params: { runId: id } }),
    trigger,
    slot,
  );
}

// Vite may replace the local emulator while a step is running. In Miniflare,
// creating the same instance reattaches it to its persisted step journal.
let attachedLocalRun: string | null = null;
async function history(env: Env, cursor: string | null) {
  const page = await syncHistory(d1MasterDB(env.RESIN_DB), cursor);
  const run = page.active;
  if (env.APP_ENV === "development" && run && run.origin !== "cli" && run.id !== attachedLocalRun) {
    attachedLocalRun = run.id;
    try {
      await env.LUNARIS_SYNC.create({ id: run.id, params: { runId: run.id } });
    } catch {
      attachedLocalRun = null;
    }
  }
  return page;
}

const app = new Hono<{ Bindings: Env & LineConfig }>();

app.get("/api/health", (context) => context.json({ status: "ok" }));
const limit = (maxSize: number) => bodyLimit({ maxSize, onError: () => errorResponse(413, "Request is too large.") });
app.use("/api/account/restore/*", limit(backupLimit + 4096));
app.use("/api/line/webhook", limit(1024 * 1024));
app.use("/api/account/notifications", limit(65536));
app.post("/api/line/webhook", (c) => webhook(c.req.raw, c.env));
app.get("/api/line/portraits/:file", (c) =>
  servePortrait(c.req.raw, c.env.RESIN_ASSETS, c.req.param("file"), c.env.LINE_MESSAGING_CHANNEL_SECRET ?? ""),
);
app.get("/api/line/icons/:file", (c) => serveBriefIcon(c.env.RESIN_ASSETS, c.req.param("file")));
app.all("/api/auth/*", (c) => authRoute(c.req.raw, c.env));
app.all("/api/*", async (context) => {
  const api = createApiApp({
    store: createD1Store(context.env.RESIN_DB),
    ...(context.env.RESIN_ASSETS ? { assets: r2AssetStore(context.env.RESIN_ASSETS) } : {}),
    masterSync: { history: (cursor) => history(context.env, cursor), start: () => start(context.env, "manual") },
    account: async (req, user) => {
      const path = new URL(req.url).pathname;
      const db = context.env.RESIN_DB;
      if (path === "/api/account/notifications" && req.method === "POST")
        return notificationAction(req, context.env, user);
      if (path === "/api/account/notifications" && ["GET", "PUT"].includes(req.method))
        return notifications(req, context.env, user);
      if (path === "/api/account/export" && req.method === "GET")
        return Response.json(await exportBackup(db, user), {
          headers: { "Cache-Control": "no-store", "Content-Disposition": 'attachment; filename="resin-runway.json"' },
        });
      if (["/api/account/restore/preview", "/api/account/restore"].includes(path) && req.method === "POST")
        return restoreBackup(db, user, await req.json().catch(() => null), path === "/api/account/restore");
      return errorResponse(404, "Unknown account operation.");
    },
    identity: (request) => resolveIdentity(request, context.env),
  });
  return api.fetch(context.req.raw, context.env, context.executionCtx);
});

export default {
  scheduled(event, env, ctx) {
    if (event.cron === briefCron) ctx.waitUntil(dispatchBriefs(env));
    if (event.cron === masterCron) ctx.waitUntil(start(env, "scheduled", event.scheduledTime));
  },
  fetch(request, env, executionContext) {
    return app.fetch(request, env, executionContext);
  },
} satisfies ExportedHandler<Env>;
