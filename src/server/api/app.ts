import { HTTPException } from "hono/http-exception";
import { Hono } from "hono";
import { z } from "zod";

import type { CharacterMaterialGuide } from "../../shared/material-guide";
import type { SyncHistory, SyncStart } from "../../shared/master-sync";
import { serveAssetResponse, type AssetStore } from "../assets/store";
import type { AuthenticatedUser } from "../auth";
import { applyEnkaPreview } from "../providers/enka";
import { prioritySchema, queueOrderSchema } from "../../shared/planning";
import { characterPlanSchema, characterProgressSchema, progressionPointSchema } from "../../shared/progression";
import type { MaterialInventory } from "../../shared/inventory";
import { eliteDropsSchema, weeklyDropsSchema, type EliteSampleSummary } from "../../shared/scheduler";
import { domainLevelSchema } from "../estimation/schemas";
import { isTravelerProfileId } from "../../shared/traveler";

const characterIdSchema = z.string().refine((value) => /^\d+$/.test(value) || isTravelerProfileId(value), "Character ID must be numeric or a known Traveler element profile");

const planFieldsSchema = z.object({
  characterId: characterIdSchema,
  source: z.enum(["manual", "enka"]).default("manual"),
  priority: prioritySchema.default("Next"),
  orderIndex: z.number().int().nonnegative().default(0),
  roleLabel: z.string().trim().max(80).optional(),
  intentTier: z.enum(["build", "farm", "wishlist"]).default("build"),
  targetWeaponInstanceId: z.string().min(1).nullable().optional(),
  weapon: z.object({ instanceId: z.string().min(1).optional(), weaponId: z.string().regex(/^\d+$/), currentLevel: z.number().int().min(1).max(90), currentAscension: z.number().int().min(0).max(6), targetLevel: z.number().int().min(1).max(90), targetAscension: z.number().int().min(0).max(6), refinement: z.number().int().min(1).max(5) }).superRefine((weapon, context) => {
    if (weapon.targetLevel < weapon.currentLevel || weapon.targetAscension < weapon.currentAscension) context.addIssue({ code: "custom", message: "Weapon target cannot be behind current progress" });
  }).optional(),
  current: characterProgressSchema.default({ level: 1, ascension: 0, talents: [1, 1, 1] }),
  target: characterProgressSchema.default({ level: 90, ascension: 6, talents: [8, 8, 8] }),
});
const planSchema = planFieldsSchema.superRefine((value, context) => {
  const monotonic = characterPlanSchema.safeParse({ current: value.current, target: value.target });
  if (!monotonic.success) for (const issue of monotonic.error.issues) context.addIssue({ code: "custom", message: issue.message, path: issue.path });
});
const planPatchSchema = planFieldsSchema.partial().superRefine((value, context) => {
  if (value.current === undefined || value.target === undefined) return;
  const monotonic = characterPlanSchema.safeParse({ current: value.current, target: value.target });
  if (!monotonic.success) for (const issue of monotonic.error.issues) context.addIssue({ code: "custom", message: issue.message, path: issue.path });
});

export const zoneSchema = z.string().max(80).refine(zone => {
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; }
}, "Unknown time zone");
const settingsSchema = z.object({ worldLevel: z.number().int().min(0).max(11).optional(), adventureRank: z.number().int().min(1).max(60).optional(), serverRegion: z.enum(["America", "Europe", "Asia", "TW_HK_MO"]).optional(), serverTimeZone: zoneSchema.optional(), displayTimeZone: zoneSchema.optional(), resinPerDay: z.number().int().min(0).max(360).optional(), resinCap: z.number().int().min(160).max(200).optional(), weeklyDiscountedClaims: z.number().int().min(0).max(3).optional(), remainingDiscountedClaims: z.number().int().min(0).max(3).optional(), enkaUid: z.string().regex(/^\d+$/).optional(), preferences: z.record(z.string(), z.unknown()).optional() }).refine((value) => Object.keys(value).length > 0, "At least one setting is required");
const enkaPreviewRequestSchema = z.object({ uid: z.string().regex(/^\d+$/) });
const enkaApplySchema = z.object({ previewId: z.string().min(1), selectedPlanIds: z.array(z.string().min(1)).default([]), selectedCharacterIds: z.array(z.string().regex(/^\d+$/)).default([]) });
const revision = z.number().int().nonnegative();
const updateSettingsSchema = z.union([
  z.strictObject({ weeklyDomainLevel: z.strictObject({
    sourceId: z.string().min(1), level: domainLevelSchema.nullable(), revision,
  }) }),
  settingsSchema,
]);
const planActionSchema = z.object({
  revision,
  action: z.enum(["start", "complete", "complete-ready", "undo", "reopen"]),
  ids: z.array(z.string().min(1)).min(1).max(500),
}).refine(({ ids, action }) => new Set(ids).size === ids.length
  && (ids.length === 1 || action === "complete-ready" || action === "undo"));
const checkFields = { revision, day: z.iso.date(), checked: z.boolean(), drops: weeklyDropsSchema.optional() };
const taskCheckSchema = z.strictObject({ ...checkFields, id: z.string().min(1), eliteDrops: eliteDropsSchema.optional() });
const weeklyCheckSchema = z.strictObject({ ...checkFields, sourceId: z.string().min(1) });
const weeklyInventorySchema = z.strictObject({
  revision, sourceId: z.string().min(1),
  items: z.array(z.strictObject({ materialId: z.string().min(1), quantity: z.number().int().nonnegative() }))
    .min(1).refine(items => new Set(items.map(item => item.materialId)).size === items.length),
});
const dailyResinSchema = z.strictObject({ revision, day: z.iso.date(), empty: z.boolean() });
const materialUseSchema = z.union([
  z.strictObject({
    action: z.enum(["preview", "apply"]), revision,
    character: characterProgressSchema.strict(), weapon: progressionPointSchema.strict().optional(),
  }),
  z.strictObject({ action: z.literal("undo"), revision }),
]);

export type ApiStore = Readonly<{
  bootstrap(user: AuthenticatedUser): Promise<unknown>;
  sharedEliteSamples(): Promise<EliteSampleSummary>;
  catalogs(): Promise<unknown>;
  materialGuide(id: string): Promise<CharacterMaterialGuide | null>;
  discoverCharacters(): Promise<unknown>;
  planAction(user: AuthenticatedUser, command: z.infer<typeof planActionSchema>): Promise<unknown>;
  useMaterials(user: AuthenticatedUser, id: string, command: z.infer<typeof materialUseSchema>): Promise<unknown>;
  taskCheck(user: AuthenticatedUser, check: z.infer<typeof taskCheckSchema | typeof weeklyCheckSchema>): Promise<unknown>;
  setDailyResin(user: AuthenticatedUser, input: z.infer<typeof dailyResinSchema>): Promise<unknown>;
  createPlan(user: AuthenticatedUser, plan: z.infer<typeof planSchema>): Promise<unknown>;
  updatePlan(user: AuthenticatedUser, id: string, plan: z.infer<typeof planPatchSchema>): Promise<object | null>;
  deletePlan(user: AuthenticatedUser, id: string): Promise<object | null>;
  putInventory(user: AuthenticatedUser, materialId: string, amounts: MaterialInventory[string]): Promise<unknown>;
  putWeeklyInventory(user: AuthenticatedUser, input: z.infer<typeof weeklyInventorySchema>): Promise<unknown>;
  putQueue(user: AuthenticatedUser, queue: z.infer<typeof queueOrderSchema>): Promise<unknown>;
  resetQueue(user: AuthenticatedUser): Promise<unknown>;
  saveEnkaPreview(user: AuthenticatedUser, preview: z.infer<typeof enkaPreviewRequestSchema>): Promise<unknown>;
  applyEnkaPreview(user: AuthenticatedUser, input: z.infer<typeof enkaApplySchema>): Promise<unknown>;
  estimates(user: AuthenticatedUser): Promise<unknown>;
  dataStatus(): Promise<unknown>;
  updateSettings(user: AuthenticatedUser, settings: z.infer<typeof updateSettingsSchema>): Promise<unknown>;
}>;

type IdentityResolver = (request: Request) => Promise<AuthenticatedUser>;
type AppBindings = { Variables: { user: AuthenticatedUser } };

const failure = (code: string, message: string, status: number, detail?: unknown): Response => Response.json({ error: { code, message, ...(detail === undefined ? {} : { detail }) } }, { status });

const parseBody = async <T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T> | Response> => {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(length) && length > 65_536) return failure("PAYLOAD_TOO_LARGE", "Request body must not exceed 64 KiB", 413);
  let body: unknown;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > 65_536) return failure("PAYLOAD_TOO_LARGE", "Request body must not exceed 64 KiB", 413);
    body = JSON.parse(text);
  } catch { return failure("INVALID_JSON", "Request body must be valid JSON", 400); }
  const parsed = schema.safeParse(body);
  return parsed.success
    ? parsed.data
    : Response.json({ error: { code: "VALIDATION_ERROR", message: "Request data did not match the required contract", issues: parsed.error.issues } }, { status: 422 });
};

export function createApiApp(options: Readonly<{ store: ApiStore; identity: IdentityResolver; assets?: AssetStore; account?: (request: Request, user: AuthenticatedUser) => Promise<Response>; masterSync?: { history(cursor: string | null): Promise<SyncHistory>; start(): Promise<SyncStart> } }>) {
  const app = new Hono<AppBindings>();
  app.onError((error) => {
    if (error instanceof HTTPException) return failure(error.status === 409 ? "PLANNER_CONFLICT" : "REQUEST_ERROR", error.message, error.status);
    if (error instanceof Response) return error;
    return failure("REQUEST_FAILED", "Could not load or update your planner. Please try again.", 500);
  });
  app.use("/api/*", async (context, next) => {
    try {
      const user = await options.identity(context.req.raw);
      const expected = context.req.header("x-account");
      if (expected && expected !== encodeURIComponent(user.id)) return failure("ACCOUNT_CHANGED", "Account changed. Reload the page.", 401);
      if (context.req.method !== "GET" && context.req.method !== "HEAD") {
        const origin = context.req.header("origin");
        if ((origin || user.provider === "LINE") && origin !== new URL(context.req.url).origin)
          return failure("INVALID_ORIGIN", "Use this app to update your account.", 403);
        if (user.provider === "LINE" && !expected) return failure("ACCOUNT_REQUIRED", "Reload the page before saving.", 403);
      }
      if (context.req.path.startsWith("/api/master-sync/") && user.role !== "admin")
        return failure("FORBIDDEN", "Master data requires administrator access.", 403);
      context.set("user", user);
      if (!context.req.path.startsWith("/api/assets/")) context.header("Cache-Control", "no-store");
      await next();
    } catch (error) {
      if (error instanceof Response) return error;
      return failure("AUTHENTICATION_ERROR", "Unable to authenticate this request", 401);
    }
  });
  app.get("/api/account", context => context.json(context.get("user")));
  app.all("/api/account/*", context => options.account?.(context.req.raw, context.get("user")) ?? failure("UNAVAILABLE", "Account service unavailable.", 503));
  app.get("/api/assets/:category/:name", (context) =>
    serveAssetResponse(context.req.raw, options.assets, context.req.param("category"), context.req.param("name")));
  app.get("/api/master-sync/runs", async (context) => {
    if (!options.masterSync) return failure("SYNC_UNAVAILABLE", "Master sync is unavailable.", 503);
    context.header("Cache-Control", "no-store");
    return context.json(await options.masterSync.history(context.req.query("before") ?? null));
  });
  app.post("/api/master-sync/runs", async (context) => {
    if (!options.masterSync) return failure("SYNC_UNAVAILABLE", "Master sync is unavailable.", 503);
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin) return failure("INVALID_ORIGIN", "Use Settings to start a sync.", 403);
    const sync = await options.masterSync.start();
    return context.json(sync, sync.joined ? 200 : 202);
  });
  app.get("/api/bootstrap", async (context) => context.json(await options.store.bootstrap(context.get("user"))));
  app.get("/api/rates/elite-wl9", async context => {
    context.header("Cache-Control", "no-store");
    return context.json(await options.store.sharedEliteSamples());
  });
  app.get("/api/catalog/characters", async (context) => context.json((await options.store.catalogs() as { characters: unknown }).characters));
  app.get("/api/catalog/characters/:id/material-guide", async (context) => {
    const parsed = characterIdSchema.safeParse(context.req.param("id"));
    if (!parsed.success) return failure("INVALID_CHARACTER", "Invalid character ID.", 400);
    const guide = await options.store.materialGuide(parsed.data);
    return guide ? context.json(guide) : failure("NOT_FOUND","Character is not in the catalog.",404);
  });
  app.post("/api/catalog/characters/discover", async (context) => context.json(await options.store.discoverCharacters()));
  app.post("/api/character-plans/actions", async (context) => {
    const command = await parseBody(context.req.raw, planActionSchema);
    return command instanceof Response ? command : context.json(await options.store.planAction(context.get("user"), command));
  });
  app.post("/api/character-plans/:id/materials", async (context) => {
    const command = await parseBody(context.req.raw, materialUseSchema);
    return command instanceof Response ? command : context.json(await options.store.useMaterials(context.get("user"), context.req.param("id"), command));
  });
  app.put("/api/daily-tasks", async (context) => {
    const check = await parseBody(context.req.raw, taskCheckSchema);
    return check instanceof Response ? check : context.json(await options.store.taskCheck(context.get("user"), check));
  });
  app.put("/api/weekly-bosses", async (context) => {
    const check = await parseBody(context.req.raw, weeklyCheckSchema);
    return check instanceof Response ? check : context.json(await options.store.taskCheck(context.get("user"), check));
  });
  app.put("/api/weekly-bosses/inventory", async (context) => {
    const input = await parseBody(context.req.raw, weeklyInventorySchema);
    return input instanceof Response ? input : context.json(await options.store.putWeeklyInventory(context.get("user"), input));
  });
  app.put("/api/daily-resin", async (context) => {
    const input = await parseBody(context.req.raw, dailyResinSchema);
    return input instanceof Response ? input : context.json(await options.store.setDailyResin(context.get("user"), input));
  });
  app.get("/api/catalog/weapons", async (context) => context.json((await options.store.catalogs() as { weapons: unknown }).weapons));
  app.post("/api/character-plans", async (context) => {
    const plan = await parseBody(context.req.raw, planSchema);
    return plan instanceof Response ? plan : context.json(await options.store.createPlan(context.get("user"), plan), 201);
  });
  app.patch("/api/character-plans/:id", async (context) => {
    const plan = await parseBody(context.req.raw, planPatchSchema);
    if (plan instanceof Response) return plan;
    const result = await options.store.updatePlan(context.get("user"), context.req.param("id"), plan);
    return result === null ? failure("NOT_FOUND", "Plan was not found for this user", 404) : context.json(result);
  });
  app.delete("/api/character-plans/:id", async (context) => {
    const result = await options.store.deletePlan(context.get("user"), context.req.param("id"));
    return result === null ? failure("NOT_FOUND", "Plan was not found for this user", 404) : context.json(result);
  });
  app.put("/api/inventory/:materialId", async (context) => {
    const amounts = await parseBody(context.req.raw, z.object({ amounts: z.array(z.number().finite().int().nonnegative()) }));
    return amounts instanceof Response ? amounts : context.json(await options.store.putInventory(context.get("user"), context.req.param("materialId"), amounts.amounts));
  });
  app.put("/api/queue", async (context) => {
    const queue = await parseBody(context.req.raw, queueOrderSchema);
    return queue instanceof Response ? queue : context.json(await options.store.putQueue(context.get("user"), queue));
  });
  app.post("/api/queue/reset-recommendation", async (context) => context.json(await options.store.resetQueue(context.get("user"))));
  app.post("/api/import/enka/preview", async (context) => {
    const input = await parseBody(context.req.raw, enkaPreviewRequestSchema);
    return input instanceof Response ? input : context.json(await options.store.saveEnkaPreview(context.get("user"), input));
  });
  app.post("/api/import/enka/apply", async (context) => {
    const input = await parseBody(context.req.raw, enkaApplySchema);
    return input instanceof Response ? input : context.json(await options.store.applyEnkaPreview(context.get("user"), input));
  });
  app.get("/api/estimates", async (context) => context.json(await options.store.estimates(context.get("user"))));
  app.get("/api/data-status", async (context) => context.json(await options.store.dataStatus()));
  app.patch("/api/settings", async (context) => {
    const settings = await parseBody(context.req.raw, updateSettingsSchema);
    return settings instanceof Response ? settings : context.json(await options.store.updateSettings(context.get("user"), settings));
  });
  app.notFound((context) => failure("NOT_FOUND", `No API endpoint matches ${context.req.method} ${context.req.path}`, 404));
  return app;
}

export { applyEnkaPreview };
