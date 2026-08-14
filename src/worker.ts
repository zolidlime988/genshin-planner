import { Hono } from "hono";

import { createApiApp } from "./server/api/app";
import { resolveIdentity } from "./server/auth";
import { createD1Store } from "./server/db/store";

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (context) => context.json({ status: "ok" }));
app.all("/api/*", async (context) => {
  const api = createApiApp({
    store: createD1Store(context.env.RESIN_DB),
    identity: (request) => resolveIdentity(request, context.env),
  });
  return api.fetch(context.req.raw, context.env, context.executionCtx);
});

export default {
  fetch(request, env, executionContext) {
    return app.fetch(request, env, executionContext);
  },
} satisfies ExportedHandler<Env>;
