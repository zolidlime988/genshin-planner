import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
};

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  accountKey: text("account_key").notNull().unique(),
  ...timestamps,
});

// Keep the stable user PK when attaching a verified LINE identity to legacy data.
export const lineAccounts = sqliteTable("line_accounts", {
  subject: text("subject").primaryKey(),
  userId: text("user_id").notNull().unique().references(() => users.id),
  displayName: text("display_name").notNull(),
  friend: integer("friend").notNull().default(0),
  friendAt: integer("friend_at").notNull().default(0),
  enabled: integer("enabled").notNull().default(0),
  briefTime: text("brief_time").notNull().default("08:00"),
  nextAt: integer("next_at"),
}, t => [index("brief_due").on(t.nextAt)]);

export const loginFlows = sqliteTable("login_flows", {
  state: text("state").primaryKey(),
  nonce: text("nonce").notNull(),
  verifier: text("verifier").notNull(),
  destination: text("destination").notNull(),
  expires: integer("expires").notNull(),
});
export const sessions = sqliteTable("sessions", {
  hash: text("hash").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id),
  expires: integer("expires").notNull(),
}, t => [index("session_expiry").on(t.expires)]);

export const briefDeliveries = sqliteTable("brief_deliveries", {
  userId: text("user_id").notNull().references(() => users.id),
  day: text("day").notNull(),
  retryKey: text("retry_key").notNull(),
  status: text("status").notNull(),
  attempts: integer("attempts").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
  retryAt: integer("retry_at"),
  message: text("message"),
}, t => [primaryKey({ columns: [t.userId, t.day] }), index("brief_retry").on(t.retryAt)]);

export const userSettings = sqliteTable("user_settings", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  worldLevel: integer("world_level").notNull().default(8),
  adventureRank: integer("adventure_rank").notNull().default(60),
  serverRegion: text("server_region").notNull().default("Asia"),
  serverTimeZone: text("server_time_zone").notNull().default("Asia/Bangkok"),
  displayTimeZone: text("display_time_zone").notNull().default("Asia/Bangkok"),
  resinPerDay: integer("resin_per_day").notNull().default(180),
  resinCap: integer("resin_cap").notNull().default(200),
  weeklyDiscountedClaims: integer("weekly_discounted_claims").notNull().default(3),
  remainingDiscountedClaims: integer("remaining_discounted_claims").notNull().default(3),
  enkaUid: text("enka_uid"),
  preferences: text("preferences").notNull().default("{}"),
  ...timestamps,
});

export const providerSyncStates = sqliteTable("provider_sync_states", {
  provider: text("provider").primaryKey(),
  etag: text("etag"),
  lastModified: text("last_modified"),
  activeSnapshotId: text("active_snapshot_id"),
  lastSuccessAt: text("last_success_at"),
  lastError: text("last_error"),
  updatedAt: text("updated_at").notNull(),
});

export const providerSnapshots = sqliteTable("provider_snapshots", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  channel: text("channel", { enum: ["stable", "prerelease"] }).notNull(),
  version: text("version").notNull(),
  state: text("state", { enum: ["staging", "active", "failed", "archived"] }).notNull(),
  sourceUrl: text("source_url").notNull(),
  sourceStamp: text("source_stamp").notNull(),
  etag: text("etag"),
  lastModified: text("last_modified"),
  fetchedAt: text("fetched_at").notNull(),
  placeholder: integer("placeholder", { mode: "boolean" }).notNull().default(false),
  payload: text("payload").notNull(),
  verification: text("verification").notNull(),
  createdAt: text("created_at").notNull(),
  activatedAt: text("activated_at"),
}, (table) => [index("provider_snapshots_provider_state").on(table.provider, table.state)]);

export const materials = sqliteTable("materials", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  sourceStamp: text("source_stamp").notNull(),
  sourceUrl: text("source_url").notNull(),
  sourceSnapshotId: text("source_snapshot_id").references(() => providerSnapshots.id),
  metadata: text("metadata").notNull().default("{}"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

export const characters = sqliteTable("characters", {
  materialGuide: text("material_guide"),
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  releaseState: text("release_state", { enum: ["released", "prerelease", "archived"] }).notNull(),
  version: text("version").notNull(),
  assetUrl: text("asset_url"),
  sourceStamp: text("source_stamp").notNull(),
  sourceUrl: text("source_url").notNull(),
  sourceSnapshotId: text("source_snapshot_id").references(() => providerSnapshots.id),
  metadata: text("metadata").notNull().default("{}"),
  ...timestamps,
});

export const weapons = sqliteTable("weapons", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  rarity: integer("rarity").notNull(),
  weaponType: text("weapon_type").notNull(),
  assetUrl: text("asset_url"),
  sourceStamp: text("source_stamp").notNull(),
  sourceUrl: text("source_url").notNull(),
  sourceSnapshotId: text("source_snapshot_id").references(() => providerSnapshots.id),
  metadata: text("metadata").notNull().default("{}"),
  ...timestamps,
});

export const requirementSets = sqliteTable("requirement_sets", {
  id: text("id").primaryKey(),
  entityKind: text("entity_kind", { enum: ["character", "weapon"] }).notNull(),
  entityId: text("entity_id").notNull(),
  version: text("version").notNull(),
  requirements: text("requirements").notNull(),
  sourceStamp: text("source_stamp").notNull(),
  sourceUrl: text("source_url").notNull(),
  sourceSnapshotId: text("source_snapshot_id").references(() => providerSnapshots.id),
  changeMarker: text("change_marker"),
  diff: text("diff"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
}, (table) => [index("requirement_sets_entity").on(table.entityKind, table.entityId, table.active)]);

export const ownedWeaponInstances = sqliteTable("owned_weapon_instances", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  weaponId: text("weapon_id").notNull().references(() => weapons.id),
  label: text("label"),
  current: text("current").notNull(),
  target: text("target").notNull().default('{"level":90,"ascension":6}'),
  level: integer("level").notNull().default(1),
  ascension: integer("ascension").notNull().default(0),
  refinement: integer("refinement").notNull().default(1),
  equippedCharacterId: text("equipped_character_id").references(() => characters.id),
  ...timestamps,
}, (table) => [index("owned_weapon_instances_user").on(table.userId)]);

export const characterPlans = sqliteTable("character_plans", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  characterId: text("character_id").notNull().references(() => characters.id),
  source: text("source", { enum: ["manual", "enka"] }).notNull().default("manual"),
  priority: text("priority", { enum: ["Must", "Next", "Later"] }).notNull().default("Next"),
  roleLabel: text("role_label"),
  intentTier: text("intent_tier", { enum: ["build", "farm", "wishlist"] }).notNull().default("build"),
  targetWeaponInstanceId: text("target_weapon_instance_id").references(() => ownedWeaponInstances.id),
  orderIndex: integer("order_index").notNull().default(0),
  startedAt: text("started_at"),
  completedAt: text("completed_at"),
  completionSnapshot: text("completion_snapshot"),
  current: text("current").notNull(),
  target: text("target").notNull(),
  ...timestamps,
}, (table) => [index("character_plans_user_order").on(table.userId, table.orderIndex)]);

export const inventory = sqliteTable("inventory", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  materialId: text("material_id").notNull().references(() => materials.id),
  amounts: text("amounts").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [primaryKey({ columns: [table.userId, table.materialId] })]);

export const queues = sqliteTable("queues", {
  revision: integer("revision").notNull().default(0),
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  mode: text("mode", { enum: ["manual", "automatic"] }).notNull().default("automatic"),
  itemIds: text("item_ids").notNull().default("[]"),
  updatedAt: text("updated_at").notNull(),
});

// One reversible spend per account. A later revision invalidates the receipt.
export const materialUseUndo = sqliteTable("material_use_undo", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  planId: text("plan_id").notNull().references(() => characterPlans.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  snapshot: text("snapshot").notNull(),
});

export const dailyTaskChecks = sqliteTable("daily_task_checks", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  gameDay: text("game_day").notNull(),
  taskId: text("task_id").notNull(),
  task: text("task").notNull(),
}, (table) => [primaryKey({ columns: [table.userId, table.gameDay, table.taskId] })]);

export const worldLevels = sqliteTable("world_levels", {
  worldLevel: integer("world_level").primaryKey(),
  active: integer("active", { mode: "boolean" }).notNull(),
  sourceStamp: text("source_stamp").notNull(),
});

export const capturedRateSets = sqliteTable("captured_rate_sets", {
  id: text("id").primaryKey(),
  version: text("version").notNull().unique(),
  source: text("source").notNull(),
  payload: text("payload").notNull(),
  immutable: integer("immutable", { mode: "boolean" }).notNull().default(true),
  capturedAt: text("captured_at").notNull(),
});

export const capturedRates = sqliteTable("captured_rates", {
  id: text("id").primaryKey(),
  setId: text("set_id").notNull().references(() => capturedRateSets.id, { onDelete: "cascade" }),
  family: text("family").notNull(),
  key: text("key").notNull(),
  payload: text("payload").notNull(),
}, (table) => [uniqueIndex("captured_rates_set_family_key").on(table.setId, table.family, table.key)]);

export const enkaPreviews = sqliteTable("enka_previews", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  uid: text("uid").notNull(),
  payload: text("payload").notNull(),
  ttlSeconds: integer("ttl_seconds").notNull(),
  fetchedAt: text("fetched_at").notNull(),
  appliedAt: text("applied_at"),
}, (table) => [index("enka_previews_user").on(table.userId, table.fetchedAt)]);

export const masterSyncRuns = sqliteTable("master_sync_runs", {
  id: text("id").primaryKey(), trigger: text("trigger").notNull(), origin: text("origin").notNull(),
  status: text("status").notNull(), result: text("result"), stage: text("stage").notNull(),
  startedAt: text("started_at").notNull(), finishedAt: text("finished_at"), touchedAt: text("touched_at").notNull(),
  liveVersion: text("live_version"), prereleaseVersion: text("prerelease_version"), summary: text("summary").notNull().default("[]"), error: text("error"),
}, (t) => [index("master_sync_newest").on(sql`${t.startedAt} DESC`, sql`${t.id} DESC`),
  uniqueIndex("master_sync_one_active").on(sql`(1)`).where(sql`status IN ('queued','running')`)]);

export const masterSyncStage = sqliteTable("master_sync_stage", {
  runId: text("run_id").notNull().references(() => masterSyncRuns.id, { onDelete: "cascade" }), kind: text("kind").notNull(),
  entityId: text("entity_id").notNull(), name: text("name").notNull(), data: text("data").notNull(),
}, (t) => [primaryKey({ columns: [t.runId,t.kind,t.entityId] })]);
