import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { validEliteDrops } from "../../domain/elite-drops";
import type { Account } from "../../shared/api";
import type { BackupCounts, BackupReview } from "../../shared/backup";
import { gradeAmountsSchema } from "../../shared/inventory";
import { prioritySchema } from "../../shared/planning";
import {
  characterPlanSchema,
  characterProgressSchema,
  progressionPointSchema,
  weaponDeltaSchema,
} from "../../shared/progression";
import { dailyTaskSchema } from "../../shared/scheduler";
import { digest, errorResponse } from "../auth";
import { zoneSchema } from "../api/app";
import { writeChanges } from "./plan-actions";

const id = z.string().min(1).max(256);
const stamp = z
  .string()
  .max(48)
  .refine((s) => Number.isFinite(Date.parse(s)));
const dates = { created_at: stamp, updated_at: stamp };
const range = (min: number, max: number) => z.int().min(min).max(max);
const uid = z.string().regex(/^\d+$/);
const point = progressionPointSchema.extend({ refinement: range(1, 5).optional() });
const settings = z.strictObject({
  ...dates,
  world_level: range(0, 11),
  adventure_rank: range(1, 60),
  server_region: z.enum(["America", "Europe", "Asia", "TW_HK_MO"]),
  server_time_zone: zoneSchema,
  display_time_zone: zoneSchema,
  resin_per_day: range(0, 360),
  resin_cap: range(160, 200),
  weekly_discounted_claims: range(0, 3),
  remaining_discounted_claims: range(0, 3),
  enka_uid: uid.nullable(),
  preferences: z.record(z.string(), z.json()),
});
const plan = z.strictObject({
  ...dates,
  id,
  character_id: id,
  source: z.enum(["manual", "enka"]),
  priority: prioritySchema,
  role_label: z.string().nullable(),
  intent_tier: z.enum(["build", "farm", "wishlist"]),
  target_weapon_instance_id: id.nullable(),
  order_index: z.int().nonnegative(),
  current: characterProgressSchema,
  target: characterProgressSchema,
  started_at: stamp.nullable(),
  completed_at: stamp.nullable(),
  completion_snapshot: z.object({ current: characterProgressSchema, weapon: point.nullable() }).nullable(),
});
const weapon = z.strictObject({
  ...dates,
  id,
  weapon_id: id,
  label: z.string().nullable(),
  current: point,
  target: point,
  level: range(1, 90),
  ascension: range(0, 6),
  refinement: range(1, 5),
  equipped_character_id: id.nullable(),
});
const schema = z.strictObject({
  format: z.literal("resin-runway"),
  version: z.literal(1),
  exportedAt: stamp,
  account: z.object({ displayName: z.string(), provider: z.string() }),
  notifications: z.unknown(), // Informational only. Never write identity or messaging state from a file.
  settings,
  queue: z.strictObject({ mode: z.enum(["automatic", "manual"]), item_ids: z.array(id), updated_at: stamp }),
  plans: z.array(plan),
  weapons: z.array(weapon),
  inventory: z.array(z.strictObject({ material_id: id, amounts: gradeAmountsSchema, updated_at: stamp })),
  checks: z.array(
    z.strictObject({
      game_day: z.iso.date(),
      task_id: z.string(),
      task: dailyTaskSchema.extend({ materialName: z.string().optional(), imageUrl: z.string().nullable().optional() }),
    }),
  ),
  imports: z.array(
    z.strictObject({
      id,
      uid,
      payload: z.record(z.string(), z.json()),
      ttl_seconds: z.int().nonnegative(),
      fetched_at: stamp,
      applied_at: stamp.nullable(),
    }),
  ),
});
type Backup = z.infer<typeof schema>;
const tables = {
  settings: "user_settings",
  queue: "queues",
  plans: "character_plans",
  weapons: "owned_weapon_instances",
  inventory: "inventory",
  checks: "daily_task_checks",
  imports: "enka_previews",
} as const;
const jsonFields = new Set([
  "current",
  "target",
  "completion_snapshot",
  "amounts",
  "item_ids",
  "task",
  "preferences",
  "payload",
]);
type Row = Record<string, unknown>;
const decode = (value: unknown) => (typeof value === "string" ? (JSON.parse(value) as unknown) : value);
function unpack(row: Row) {
  const out: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === "revision" || key === "user_id") continue;
    out[key] = jsonFields.has(key) ? decode(value) : value;
  }
  if (out.completion_snapshot) {
    const snap = out.completion_snapshot as Row;
    out.completion_snapshot = { current: decode(snap.current), weapon: decode(snap.weapon) };
  }
  return out;
}
export async function exportBackup(db: D1Database, user: Account) {
  const select = (sql: string) => db.prepare(sql + " WHERE user_id=?").bind(user.id);
  const [s, q, p, w, i, c, e, n, h] = await db.batch<Row>([
    ...Object.values(tables).map((table) => select("SELECT * FROM " + table)),
    select("SELECT enabled, brief_time FROM line_accounts"),
    select("SELECT day,status,attempts,updated_at FROM brief_deliveries"),
  ]);
  const plans = p!.results.map(unpack);
  const queue = unpack(q!.results[0]!);
  // Previous versions could leave deleted IDs in a manual queue.
  const ids = new Set(plans.map((row) => row.id));
  queue.item_ids = [...new Set((queue.item_ids as string[]).filter((key) => ids.has(key)))];
  return {
    format: "resin-runway",
    version: 1,
    exportedAt: new Date().toISOString(),
    account: { displayName: user.displayName, provider: user.provider },
    notifications: { preferences: n!.results[0] ?? null, history: h!.results },
    settings: unpack(s!.results[0]!),
    queue,
    plans,
    weapons: w!.results.map(unpack),
    inventory: i!.results.map(unpack),
    checks: c!.results.map(unpack),
    imports: e!.results.map(unpack),
  };
}

function requireValid(ok: boolean, message = "Inconsistent references in the backup."): asserts ok {
  if (!ok) throw new HTTPException(422, { message });
}
function unique(keys: string[]) {
  const set = new Set(keys);
  requireValid(set.size === keys.length, "Duplicate entries in the backup.");
  return set;
}
async function validate(db: D1Database, file: Backup) {
  const planIds = unique(file.plans.map((p) => p.id));
  const characters = unique(file.plans.map((p) => p.character_id));
  unique(file.weapons.map((w) => w.id));
  unique(file.imports.map((p) => p.id));
  unique(file.checks.map((c) => c.game_day + c.task_id));
  const materials = unique(file.inventory.map((i) => i.material_id));
  const weapons = new Map(file.weapons.map((w) => [w.id, w]));
  for (const key of unique(file.queue.item_ids)) requireValid(planIds.has(key));
  const legal = (current: z.infer<typeof point>, target: z.infer<typeof point>) =>
    weaponDeltaSchema.safeParse({
      rarity: 5,
      currentLevel: current.level,
      currentAscension: current.ascension,
      targetLevel: target.level,
      targetAscension: target.ascension,
    }).success;
  for (const w of weapons.values()) {
    if (w.equipped_character_id) characters.add(w.equipped_character_id);
    requireValid(
      legal(w.current, w.target) && w.level === w.current.level && w.ascension === w.current.ascension,
      "Invalid weapon progress.",
    );
  }
  for (const p of file.plans) {
    requireValid(characterPlanSchema.safeParse(p).success, "Invalid character progress.");
    const w = weapons.get(p.target_weapon_instance_id ?? "");
    requireValid(!p.target_weapon_instance_id || !!w);
    const snap = p.completion_snapshot;
    requireValid(!!snap === !!p.completed_at);
    if (snap) {
      requireValid(characterPlanSchema.safeParse({ current: snap.current, target: p.target }).success);
      requireValid(w ? !!snap.weapon && legal(snap.weapon, w.target) : !snap.weapon);
    }
  }
  for (const check of file.checks) {
    const t = check.task;
    let key: unknown;
    try {
      key = JSON.parse(t.id);
    } catch {
      key = null;
    }
    requireValid(
      t.checked &&
        (!t.drops || t.kind === "weeklyBoss") &&
        (!t.elite || t.kind === "eliteBoss") &&
        (!t.eliteDrops || validEliteDrops(t, t.eliteDrops)) &&
        t.id === check.task_id &&
        t.day === check.game_day &&
        Array.isArray(key) &&
        key.length === 3 &&
        key[0] === t.planId &&
        key[1] === t.kind &&
        typeof key[2] === "string" &&
        t.discounts <= t.runs &&
        t.resin <= 360 &&
        t.runs <= 18 &&
        t.discounts <= 3,
    );
    // Historical checks can legitimately outlive both the plan and the source.
  }
  const references = { characters, materials, weapons: new Set(file.weapons.map((w) => w.weapon_id)) };
  for (const [table, keys] of Object.entries(references)) {
    const missing = await db
      .prepare(
        `SELECT value FROM json_each(?) WHERE value NOT IN
      (SELECT id FROM ${table} ${table === "weapons" ? "WHERE rarity IN (3,4,5)" : ""}) LIMIT 1`,
      )
      .bind(JSON.stringify([...keys]))
      .first();
    requireValid(!missing, "The backup references unavailable " + table + ". Sync Master data and retry.");
  }
}

function replacement(db: D1Database, user: Account, b: Backup) {
  const changes: D1PreparedStatement[] = [];
  const planIds = new Map(b.plans.map((p) => [p.id, crypto.randomUUID()]));
  const weapons = new Map(b.weapons.map((w) => [w.id, crypto.randomUUID()]));
  for (const table of [tables.plans, tables.weapons, tables.inventory, tables.checks, tables.imports])
    changes.push(db.prepare("DELETE FROM " + table + " WHERE user_id=?").bind(user.id));
  // All column names originate in the strict schema. Chunk JSON below D1's per-value limit.
  function insert(table: string, rows: Row[]) {
    if (!rows.length) return;
    const keys = Object.keys(rows[0]!);
    const statement = db.prepare(`INSERT INTO ${table} (user_id,${keys.join(",")})
      SELECT ?,${keys.map((key) => "json_extract(value,'$." + key + "')").join(",")} FROM json_each(?)`);
    let chunk: string[] = [],
      length = 0;
    const flush = () => {
      if (chunk.length) changes.push(statement.bind(user.id, "[" + chunk.join(",") + "]"));
      chunk = [];
      length = 0;
    };
    for (const row of rows) {
      const item = JSON.stringify(row);
      requireValid(item.length < 400000, "An individual backup record is too large.");
      if (length + item.length > 400000) flush();
      chunk.push(item);
      length += item.length + 1;
    }
    flush();
  }
  const keys = Object.keys(settings.shape);
  changes.push(
    db
      .prepare(
        "UPDATE user_settings SET " +
          keys.map((key) => key + "=json_extract(?1,'$." + key + "')").join(",") +
          " WHERE user_id=?2",
      )
      .bind(JSON.stringify(b.settings), user.id),
  );
  changes.push(
    db
      .prepare("UPDATE queues SET mode=?,item_ids=?,updated_at=? WHERE user_id=?")
      .bind(b.queue.mode, JSON.stringify(b.queue.item_ids.map((id) => planIds.get(id))), b.queue.updated_at, user.id),
  );
  insert(
    tables.weapons,
    b.weapons.map((w) => ({ ...w, id: weapons.get(w.id) })),
  );
  insert(
    tables.plans,
    b.plans.map((p) => ({
      ...p,
      id: planIds.get(p.id),
      target_weapon_instance_id: weapons.get(p.target_weapon_instance_id ?? "") ?? null,
    })),
  );
  insert(tables.inventory, b.inventory);
  insert(
    tables.checks,
    b.checks.map((c) => {
      const old = c.task.planId;
      if (!planIds.has(old)) planIds.set(old, crypto.randomUUID());
      const planId = planIds.get(old)!;
      const taskId = JSON.stringify([planId, c.task.kind, (JSON.parse(c.task_id) as string[])[2]]);
      // An import restores personal history only. A backup is never consent
      // to publish another account's observations or count a run twice.
      return { ...c, task_id: taskId, task: { ...c.task, id: taskId, planId,
        ...(c.task.eliteDrops && { eliteDrops: { ...c.task.eliteDrops, share: false } }) } };
    }),
  );
  // Restored preview history is inert. A new Enka import requires a live preview.
  insert(
    tables.imports,
    b.imports.map((i) => ({ ...i, id: "archive:" + crypto.randomUUID() })),
  );
  return changes;
}

export async function restoreBackup(db: D1Database, user: Account, input: unknown, apply: boolean) {
  const request = z
    .object({
      file: schema,
      confirmation: z
        .object({ accountId: id, revision: z.int().nonnegative(), digest: z.string(), replace: z.literal(true) })
        .optional(),
    })
    .safeParse(input);
  if (!request.success)
    return errorResponse(
      422,
      "Invalid backup or unsupported version. Check " + request.error.issues[0]?.path.join(".") + ".",
    );
  const { file, confirmation } = request.data;
  const fields = ["plans", "weapons", "inventory", "checks", "imports"] as const;
  const snapshot = await db
    .prepare(
      `SELECT revision, ${fields.map((k) => `(SELECT count(*) FROM ${tables[k]} WHERE user_id=?1) AS ${k}`).join(",")}
    FROM queues WHERE user_id=?1`,
    )
    .bind(user.id)
    .first<BackupCounts & { revision: number }>();
  if (!snapshot) return errorResponse(409, "Reload your account first.");
  const { revision, ...current } = snapshot;
  const hash = await digest(JSON.stringify(file));
  if (
    apply &&
    (!confirmation ||
      confirmation.accountId !== user.id ||
      confirmation.digest !== hash ||
      confirmation.revision !== revision)
  )
    return errorResponse(409, "Account or file changed. Review the backup again.");
  await validate(db, file);
  const changes = replacement(db, user, file);
  if (!apply) {
    const incoming = Object.fromEntries(fields.map((k) => [k, file[k].length])) as BackupCounts;
    return Response.json({ accountId: user.id, revision, digest: hash, current, incoming } satisfies BackupReview);
  }
  await writeChanges(db, user, changes, revision);
  return Response.json({ ok: true });
}
