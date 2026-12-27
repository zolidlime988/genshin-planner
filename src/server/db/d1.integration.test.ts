// @vitest-environment node
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";

import { exportBackup, restoreBackup } from "./backup";
import { buildCard } from "../brief-card";
import { legacyLink } from "./legacy-link";
import { authRoute, digest, resolveIdentity } from "../auth";
import { dispatchBriefs, notifications, webhook } from "../notifications";
import type { BackupReview } from "../../shared/backup";
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { createD1Store } from "./store";
import { memoryAssetStore } from "../assets/store";
import { activityName } from "../../shared/activity";
import { createApiApp } from "../api/app";
import worker from "../../worker";
import { discoverCharacters } from "../providers/discover-characters";
import { lunarisFeed } from "../../test/master-sync-fixtures";
import { getCharacterMaterialGuide } from "./character-material-guide";
import { d1MasterDB } from "../master-sync/db";
import { claimRun, syncHistory } from "../master-sync/runs";
import { runMasterSync } from "../master-sync/runner";
import type { BootstrapResponse, CatalogResponse, PlanAction } from "../../shared/api";

const run = promisify(execFile);
const roots: string[] = [];
const cli = resolve(process.cwd(), "node_modules/.bin/wrangler");
const execute = async (args: string[]): Promise<string> => (await run(cli, args, { cwd: process.cwd(), env: { ...process.env, WRANGLER_LOG_PATH: "/private/tmp/resin-wrangler-logs", XDG_CONFIG_HOME: "/private/tmp/resin-xdg" } })).stdout;
const fixture = async (): Promise<string> => {
  const root = await mkdtemp(resolve(tmpdir(), "resin-d1-integration-")); roots.push(root);
  await execute(["d1", "migrations", "apply", "RESIN_DB", "--local", "--persist-to", root]);
  await execute(["d1", "execute", "RESIN_DB", "--local", "--persist-to", root, "--file", "scripts/local-seed.sql"]);
  return root;
};
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe("local D1 migration integration", () => {
  it("persists seed data and scopes plans to their user", async () => {
    const root = await fixture();
    await execute(["d1", "execute", "RESIN_DB", "--local", "--persist-to", root, "--command", "INSERT INTO users VALUES ('other','other@example.test','now','now'); INSERT INTO character_plans (id,user_id,character_id,current,target,created_at,updated_at) VALUES ('other-plan','other','10000063','{}','{}','now','now');"]);
    const output = await execute(["d1", "execute", "RESIN_DB", "--local", "--persist-to", root, "--command", "SELECT id,user_id FROM character_plans WHERE id IN ('demo-shenhe','other-plan') ORDER BY id", "--json"]);
    const rows = JSON.parse(output) as Array<{ results: Array<{ id: string; user_id: string }> }>;
    expect(rows[0]?.results).toEqual([{ id: "demo-shenhe", user_id: "dev:demo@resin.runway" }, { id: "other-plan", user_id: "other" }]);
  }, 20_000);

  it("retains last-known-good snapshot when a staged snapshot fails", async () => {
    const root = await fixture();
    await execute(["d1", "execute", "RESIN_DB", "--local", "--persist-to", root, "--command", "INSERT INTO provider_snapshots (id,provider,channel,version,state,source_url,source_stamp,fetched_at,payload,verification,created_at) VALUES ('good','lunaris','stable','7.0.0','active','fixture','stamp','now','{}','verified','now'); INSERT INTO provider_sync_states (provider,active_snapshot_id,updated_at) VALUES ('lunaris','good','now'); INSERT INTO provider_snapshots (id,provider,channel,version,state,source_url,source_stamp,fetched_at,payload,verification,created_at) VALUES ('bad','lunaris','stable','7.1.0','failed','fixture','stamp','now','{}','failed-validation','now'); UPDATE provider_sync_states SET last_error='validation failed' WHERE provider='lunaris';"]);
    const output = await execute(["d1", "execute", "RESIN_DB", "--local", "--persist-to", root, "--command", "SELECT active_snapshot_id,last_error FROM provider_sync_states WHERE provider='lunaris'", "--json"]);
    const rows = JSON.parse(output) as Array<{ results: Array<{ active_snapshot_id: string; last_error: string }> }>;
    expect(rows[0]?.results).toEqual([{ active_snapshot_id: "good", last_error: "validation failed" }]);
  }, 20_000);
});
it("persists Empty Resin for one account until Undo or the 04:00 server reset", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T03:59:00+07:00") });
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(proxy.env.RESIN_DB);
    const app = createApiApp({ identity: async () => user, store });
    const load = async (account = user) => await store.bootstrap(account) as BootstrapResponse;
    const set = (state: BootstrapResponse, empty: boolean) => app.request("/api/daily-resin", {
      method: "PUT", body: JSON.stringify({ day: state.today.day, revision: state.revision, empty }),
      headers: { "content-type": "application/json" },
    });
    const before = await load();
    expect(before.today.tasks.length).toBeGreaterThan(0);
    expect((await set(before, true)).status).toBe(200);
    const empty = await load();
    expect(empty.today).toEqual({ ...before.today, resinEmpty: true, tasks: [] });
    expect(empty.settings).toEqual(before.settings);
    expect(empty.inventory).toEqual(before.inventory);
    expect(empty.queue.map(p => p.status)).toEqual(before.queue.map(p => p.status));
    expect((await load({ ...user, id: "other" })).today.resinEmpty).toBe(false);
    expect((await set(before, false)).status).toBe(409);
    expect((await set(empty, false)).status).toBe(200);
    const restored = await load();
    expect(restored.today).toEqual(before.today);
    expect(restored.estimates).toEqual(before.estimates);
    expect((await set(restored, true)).status).toBe(200);
    const last = await load();
    vi.setSystemTime(new Date("2026-12-07T04:00:00+07:00"));
    expect((await load()).today).toMatchObject({ day: "2026-12-07", resinEmpty: false, budget: before.today.budget });
    expect((await set(last, true)).status).toBe(409);
  } finally { vi.useRealTimers(); await proxy.dispose(); }
}, 30000);

it("serves V2 even on an older D1 snapshot, scopes level overrides and activates WL9", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    const db = proxy.env.RESIN_DB;
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(db);
    const app = createApiApp({ identity: async () => user, store });
    const load = async (account = user) => await store.bootstrap(account) as BootstrapResponse;
    const override = (revision: number, level: number | null, sourceId = "Signora") => app.request("/api/settings", {
      method: "PATCH", body: JSON.stringify({ weeklyDomainLevel: { sourceId, level, revision } }),
    });
    expect(await db.prepare("SELECT active FROM world_levels WHERE world_level=9").first("active")).toBe(1);
    expect(await db.prepare("SELECT count(*) AS n FROM captured_rates WHERE set_id='captured-v2'").first("n")).toBe(26);
    await db.prepare("DELETE FROM captured_rates WHERE set_id='captured-v2'").run();
    await store.updateSettings(user, { worldLevel: 9, adventureRank: 60 });
    const state = await load();
    expect(state.capturedRates.map(s => [s.version, s.rows.length])).toEqual([["v2", 26], ["v1", 25], ["personal", 0]]);
    const rate = (s: BootstrapResponse, source = "Signora") => s.weekly.bosses.find(b => b.sourceId === source)?.rate;
    expect(rate(state)).toMatchObject({ bossLevel: 90, mean: 2.1, automatic: true });
    expect(rate(state, "Wolf of the North")).toMatchObject({ bossLevel: 104, mean: 2.4 });
    expect(state.estimates.blockers.join()).not.toContain("rates-not-configured");
    expect((await override(state.revision, 70, "Wolf of the North")).status).toBe(422);
    expect((await override(state.revision, 70)).status).toBe(200);
    expect((await override(state.revision, 80)).status).toBe(409);
    const selected = await load();
    expect(rate(selected)).toMatchObject({ bossLevel: 70, mean: 1, automatic: false });
    expect(rate(await load({ ...user, id: "another" }))?.bossLevel).toBe(90);
    expect((await override(selected.revision, null)).status).toBe(200);
    expect(rate(await load())).toMatchObject({ bossLevel: 90, automatic: true });
    await store.updateSettings(user, { adventureRank: 44 });
    expect((await override((await load()).revision, 80)).status).toBe(422);
    // Do not attribute old entries to today's AR. Multiple drops in a claim share a denominator.
    for (const [day, bossLevel, resin, amounts] of [
      ["2026-01-01", undefined, 30, [1]], ["2026-01-08", 90, 60, [1, 2]], ["2026-01-15", 90, 30, [2]],
    ] as const) {
      const task = { sourceId: "Signora", materialId: "weekly-shogun", kind: "weeklyBoss", checked: true,
        bossLevel, resin, drops: amounts.map((quantity, i) => ({ materialId: String(113025 + i), quantity })) };
      await db.prepare("INSERT INTO daily_task_checks (user_id, game_day, task_id, task) VALUES (?, ?, ?, ?)")
        .bind(user.id, day, "claim", JSON.stringify(task)).run();
    }
    const samples = (await load()).capturedRates.find(set => set.version === "personal")!.rows;
    expect(samples.map(row => JSON.parse(row.payload) as unknown)).toMatchObject([
      { bossLevel: 90, sampleRuns: 2, weeklyMaterial: { mean: 2.5, min: 2, max: 3 }, resinCost: 45 },
      { bossLevel: null, sampleRuns: 1, weeklyMaterial: { mean: 1 } },
    ]);
  } finally { await proxy.dispose(); }
}, 30_000);

it("records individual elite runs once, scopes personal history and only pools consented WL9 rewards", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T10:00:00+07:00") });
    const db = proxy.env.RESIN_DB;
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const other = { ...user, id: "dev:other" };
    const store = createD1Store(db);
    const app = createApiApp({ identity: async () => user, store });
    const load = async (account = user) => await store.bootstrap(account) as BootstrapResponse;
    const personal = (s: BootstrapResponse) => s.capturedRates.find(set => set.version === "personal")!.rows;
    await db.prepare(`UPDATE character_plans SET current = '{"level":40,"ascension":1,"talents":[1,1,1]}',
      target = '{"level":70,"ascension":4,"talents":[1,1,1]}', target_weapon_instance_id = NULL
      WHERE id = 'demo-shenhe'`).run();
    await store.updateSettings(user, { worldLevel: 9, resinPerDay: 80 });
    await store.putInventory(user, "mora", [9000000]);
    await store.putInventory(user, "character-xp", [9000000]);
    await store.putInventory(user, "shivada", [2, 1, 0, 0]);
    const before = await load();
    const task = before.today.tasks.find(row => row.kind === "eliteBoss")!;
    expect(task).toMatchObject({ runs: 2, checked: false, resin: 80, sourceId: "coral-defender",
      elite: { worldLevel: 9, bossMaterialId: "dragonheir", gemMaterialId: "shivada" } });
    const check = (s: BootstrapResponse, checked: boolean, extra = {}) => app.request("/api/daily-tasks", {
      method: "PUT", body: JSON.stringify({ revision: s.revision, day: s.today.day, id: task.id, checked, ...extra }),
    });
    const gem = { materialId: "shivada", amounts: [4, 2, 1, 0] };
    const eliteDrops = { boss: [3, 4], gems: [gem, { materialId: "104141", amounts: [1, 1, 0, 0] }], share: true };
    for (const invalid of [{ boss: [] }, { boss: [4] }, { boss: [2, 3] }, { boss: [4, 5] }, { boss: [3.5, 4] },
      { gems: [gem, gem] }, { gems: [{ ...gem, materialId: "mora" }] }, { gems: [{ ...gem, amounts: [2, -1, 0, 0] }] },
      { gems: [{ ...gem, amounts: [9000, 1, 0, 0] }] }, { worldLevel: 9 }]) {
      expect((await check(before, true, { eliteDrops: { ...eliteDrops, ...invalid } })).status).toBe(422);
    }
    expect((await check(before, false, { eliteDrops })).status).toBe(422);
    expect((await check(before, true, { day: "2026-12-21", eliteDrops })).status).toBe(409);
    expect((await check(before, true)).status).toBe(200); // same as a LINE tap
    const marked = await load();
    expect(marked.today.spent).toBe(80);
    expect(marked.inventory).toEqual(before.inventory);
    expect(personal(marked)).toHaveLength(0);
    expect((await store.sharedEliteSamples()).runs).toBe(0);
    await store.updateSettings(user, { worldLevel: 8 });
    expect((await check(marked, true, { eliteDrops })).status).toBe(409);
    const changed = await load();
    expect((await check(changed, true, { eliteDrops })).status).toBe(200);
    expect((await check(changed, true, { eliteDrops })).status).toBe(200);
    const saved = await load();
    expect(saved.today.spent).toBe(80);
    expect(saved.inventory).toMatchObject({ dragonheir: [7], shivada: [6, 3, 1, 0], "104141": [1, 1, 0, 0] });
    expect(saved.today.tasks.find(t => t.checked)).toMatchObject({ elite: { worldLevel: 9 }, eliteDrops });
    expect(JSON.parse(personal(saved)[0]!.payload)).toMatchObject({ worldLevel: 9, sampleRuns: 2, gemRuns: 2,
      bossMaterial: { mean: 3.5, min: 3, max: 4 }, gems: [2.5, 1.5, 0.5, 0], gemEquivalentMean: 11.5 });
    expect((await check(saved, true, { eliteDrops: { ...eliteDrops, boss: [3, 3] } })).status).toBe(409);
    const summary = { runs: 2, threes: 1, fours: 1, gemRuns: 2, slivers: 5, fragments: 3, chunks: 1, gemstones: 0 };
    expect(await (await app.request("/api/rates/elite-wl9")).json()).toEqual(summary);
    expect(personal(await load(other))).toHaveLength(0);
    const file = await exportBackup(db, user);
    const review = await (await restoreBackup(db, other, { file }, false)).json<BackupReview>();
    expect((await restoreBackup(db, other, { file, confirmation: { ...review, replace: true } }, true)).status).toBe(200);
    expect(personal(await load(other))).toEqual(personal(saved));
    expect(await store.sharedEliteSamples()).toEqual(summary);
    await store.putInventory(user, "shivada", [6, 3, 0, 0]);
    expect((await check(await load(), false)).status).toBe(409);
    expect((await load()).inventory.dragonheir).toEqual([7]);
    expect(await store.sharedEliteSamples()).toEqual(summary);
    await store.putInventory(user, "shivada", [8, 3, 1, 2]);
    expect((await check(await load(), false)).status).toBe(200);
    const undone = await load();
    expect(undone.today.spent).toBe(0);
    expect(undone.inventory.shivada).toEqual([4, 1, 0, 2]);
    expect(undone.inventory.dragonheir).toEqual([0]);
    expect(personal(undone)).toHaveLength(0);
    expect((await store.sharedEliteSamples()).runs).toBe(0);
    expect((await check(undone, true, { eliteDrops: { ...eliteDrops, boss: [2, 3] } })).status).toBe(422);
    const privateDrops = { share: false, gems: [], boss: [2, 3] };
    expect((await check(undone, true, { eliteDrops: privateDrops })).status).toBe(200);
    await store.updateSettings(user, { worldLevel: 9 });
    vi.setSystemTime(new Date("2026-12-29T10:00:00+07:00"));
    const later = await load();
    expect(JSON.parse(personal(later)[0]!.payload)).toMatchObject({ worldLevel: 8, sampleRuns: 2, gemRuns: 0 });
    expect((await check(later, true, { eliteDrops: { ...privateDrops, boss: [3, 3] } })).status).toBe(200);
    expect(personal(await load())).toHaveLength(2);
    expect((await store.sharedEliteSamples()).runs).toBe(0);
  } finally { vi.useRealTimers(); await proxy.dispose(); }
}, 30_000);

it("shares one weekly claim across drops, plans and days, with Undo until the server's Monday reset", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-21T10:00:00+07:00") });
    const db = proxy.env.RESIN_DB;
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(db);
    const app = createApiApp({ identity: async () => user, store });
    const load = async (account = user) => await store.bootstrap(account) as BootstrapResponse;
    const sourceId = "Matrix of Eternally Transcendent Algorithms";
    const matrix = (s: BootstrapResponse) => s.weekly.bosses.find((boss) => boss.sourceId === sourceId)!;
    const check = (s: BootstrapResponse, checked: boolean, extra = {}) => app.request("/api/weekly-bosses", {
      method: "PUT", body: JSON.stringify({ revision: s.revision, day: s.today.day, sourceId, checked, ...extra }),
    });
    for (const [id, name, setId] of [["113095", "Crown", "shenhe-r1"], ["113096", "Essence", "zhongli-r1"]] as const) {
      await db.prepare(`INSERT INTO materials (id, name, kind, source_stamp, source_url, metadata, created_at, updated_at)
        SELECT ?, ?, kind, source_stamp, source_url, json_set(metadata, '$.source.sourceId', ?, '$.source.weeklyMaterialId', ?),
          created_at, updated_at FROM materials WHERE id = 'weekly-shogun'`).bind(id, name, id, id).run();
      await db.prepare("UPDATE requirement_sets SET requirements = json_set(requirements, '$.mappings.weeklyMaterial', ?) WHERE id = ?")
        .bind(id, setId).run();
    }
    await store.putInventory(user, "113095", [1]);
    const before = await load();
    expect(before.weekly).toMatchObject({ start: "2026-12-21", reset: "2026-12-28", discountsLeft: 3 });
    expect(matrix(before).drops).toHaveLength(2);
    expect(before.queue[0]?.estimate.allocationMissing["113095"]).toEqual([5]);
    const task = before.today.tasks.find((t) => t.sourceId === sourceId)!;
    expect(task).toMatchObject({ planId: "demo-shenhe", checked: false, resin: 30 });
    expect((await check(before, true, { resin: 1 })).status).toBe(422);
    expect((await check(before, true, { sourceId: "unknown" })).status).toBe(409);
    const crown = { materialId: "113095", quantity: 2 };
    const drops = [crown, { materialId: "113096", quantity: 1 }];
    for (const invalid of [[], [crown, crown], [{ ...crown, quantity: -1 }], [{ ...crown, quantity: 0.5 }],
      [{ ...crown, materialId: "weekly-shogun" }]]) {
      expect((await check(before, true, { drops: invalid })).status).toBe(422);
    }
    expect((await check(before, false, { drops })).status).toBe(422);
    const regular = before.today.tasks.find((t) => t.kind !== "weeklyBoss")!;
    expect((await app.request("/api/daily-tasks", { method: "PUT", body: JSON.stringify({
      day: task.day, revision: before.revision, id: regular.id, checked: true, drops,
    }) })).status).toBe(422);
    expect((await app.request("/api/daily-tasks", { method: "PUT", body: JSON.stringify({
      day: task.day, revision: before.revision, id: task.id, checked: true,
    }) })).status).toBe(200);
    const marked = await load();
    expect(marked.today.spent).toBe(30);
    expect(marked.weekly.discountsLeft).toBe(2);
    expect(matrix(marked).claim).toEqual({ id: task.id, day: task.day, resin: 30, bossLevel: 90 });
    const personal = (state: BootstrapResponse) => state.capturedRates.find(set => set.version === "personal")!.rows;
    expect(personal(marked)).toHaveLength(0);
    expect(marked.queue[0]?.status).toBe("in-progress");
    expect(marked.inventory).toEqual(before.inventory);
    expect(marked.queue[0]?.estimate.allocationMissing["113095"]).toEqual([5]);
    expect((await check(before, true)).status).toBe(200);
    expect((await load()).revision).toBe(marked.revision);
    expect((await check(before, false)).status).toBe(409);
    expect(matrix(await load({ ...user, id: "other" })).claim).toBeUndefined();

    // A legacy receipt stored the drop ID. The original plan can disappear before Undo.
    await db.prepare("UPDATE daily_task_checks SET task = json_set(task, '$.sourceId', '113095') WHERE task_id = ?")
      .bind(task.id).run();
    await store.planAction(user, { action: "complete", ids: ["demo-shenhe"], revision: marked.revision });
    vi.setSystemTime(new Date("2026-12-22T04:00:00+07:00"));
    const tomorrow = await load();
    expect(tomorrow.today.spent).toBe(0);
    expect(tomorrow.today.tasks.some((t) => t.sourceId === sourceId)).toBe(false);
    expect(matrix(tomorrow).claim).toEqual(matrix(marked).claim);
    // Add the actual rewards to yesterday's LINE/legacy claim without a second charge.
    expect((await check(tomorrow, true, { drops })).status).toBe(200);
    expect((await check(tomorrow, true, { drops: [...drops].reverse() })).status).toBe(200);
    const credited = await load();
    expect(credited.today.spent).toBe(0);
    expect(credited.weekly.discountsLeft).toBe(2);
    expect(credited.revision).toBe(tomorrow.revision + 1);
    expect(matrix(credited).claim).toMatchObject({ day: task.day, drops });
    expect(personal(credited)).toHaveLength(1);
    expect(JSON.parse(personal(credited)[0]!.payload)).toMatchObject({
      name: sourceId, sampleRuns: 1, weeklyMaterial: { mean: 3, min: 3, max: 3 }, bossLevel: 90,
    });
    expect(personal(await load({ ...user, id: "other" }))).toHaveLength(0);
    expect(credited.inventory).toMatchObject({ "113095": [3], "113096": [1] });
    expect((await load({ ...user, id: "other" })).inventory["113095"]).toBeUndefined();
    expect((await check(credited, true, { drops: [crown] })).status).toBe(409);
    await store.putInventory(user, "113095", [7]);
    await store.putInventory(user, "113096", [0]);
    const spent = await load();
    expect((await check(spent, false)).status).toBe(409);
    const unchanged = await load();
    expect(unchanged.inventory).toEqual(spent.inventory);
    expect(unchanged.revision).toBe(spent.revision);
    expect(matrix(unchanged).claim).toEqual(matrix(credited).claim);
    await store.putInventory(user, "113096", [1]);
    expect((await check(await load(), false)).status).toBe(200);
    const restored = await load();
    expect(restored.inventory["113095"]).toEqual([5]);
    expect(restored.inventory["113096"]).toEqual([0]);
    expect(personal(restored)).toHaveLength(0);
    expect(restored.weekly.discountsLeft).toBe(3);
    expect(restored.today.tasks.find((t) => t.sourceId === sourceId)).toMatchObject({ planId: "demo-zhongli", materialId: "113096" });
    expect((await check(restored, true, { drops })).status).toBe(200);
    const claimed = await load();
    expect(claimed.inventory).toMatchObject({ "113095": [7], "113096": [1] });
    const receipt = claimed.today.tasks.find((t) => t.sourceId === sourceId)!;
    expect(receipt).toMatchObject({ checked: true, resin: 30, drops });
    const undo = () => app.request("/api/daily-tasks", { method: "PUT", body: JSON.stringify({
      day: receipt.day, revision: claimed.revision, id: receipt.id, checked: false,
    }) });
    expect((await undo()).status).toBe(200);
    expect((await undo()).status).toBe(200);
    const unchecked = await load();
    expect(unchecked.inventory).toEqual(restored.inventory);
    expect(unchecked.today.spent).toBe(0);
    expect((await check(unchecked, true, { drops })).status).toBe(200);
    // A new forecast difficulty must never reclassify an older claim.
    await store.updateSettings(user, { weeklyDomainLevel: { sourceId, level: 70, revision: (await load()).revision } });
    vi.setSystemTime(new Date("2026-12-28T03:59:59+07:00"));
    const sunday = await load();
    expect(matrix(sunday).claim?.day).toBe("2026-12-22");
    vi.setSystemTime(new Date("2026-12-28T04:00:00+07:00"));
    expect((await check(sunday, false)).status).toBe(409);
    const monday = await load();
    expect(monday.weekly).toMatchObject({ start: "2026-12-28", reset: "2027-01-04", discountsLeft: 3 });
    expect(matrix(monday).claim).toBeUndefined();
    expect(matrix(monday).rate?.bossLevel).toBe(70);
    expect(JSON.parse(personal(monday)[0]!.payload)).toMatchObject({ bossLevel: 90, sampleRuns: 1, weeklyMaterial: { mean: 3 } });
    expect(monday.inventory).toEqual(claimed.inventory);
    expect(monday.today.tasks.some((t) => t.sourceId === sourceId)).toBe(false);
    expect(monday.queue[0]?.estimate.weeklyConversions).toEqual([{ from: "113095", to: "113096", quantity: 5 }]);
    await store.putInventory(user, "113095", [4]);
    expect((await load()).today.tasks.find((t) => t.sourceId === sourceId)?.checked).toBe(false);
  } finally { vi.useRealTimers(); await proxy.dispose(); }
}, 30000);

it("edits weekly inventory atomically without a claim and spends only confirmed conversion inputs with Undo", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    const db = proxy.env.RESIN_DB;
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(db);
    const app = createApiApp({ identity: async () => user, store });
    const load = async () => await store.bootstrap(user) as BootstrapResponse;
    const id = "demo-shenhe";
    const current = { level: 90, ascension: 6, talents: [8, 8, 8] as [number, number, number] };
    const target = { ...current, talents: [8, 10, 8] as [number, number, number] };
    await store.updatePlan(user, id, { current, target, targetWeaponInstanceId: null });
    for (const drop of ["113025", "113027"]) {
      await db.prepare(`INSERT INTO materials (id, name, kind, source_stamp, source_url, metadata, created_at, updated_at)
        SELECT ?, ?, kind, source_stamp, source_url, json_set(metadata, '$.source.sourceId', ?, '$.source.weeklyMaterialId', ?),
          created_at, updated_at FROM materials WHERE id = 'weekly-shogun'`).bind(drop, drop, drop, drop).run();
    }
    await db.prepare("UPDATE requirement_sets SET requirements = json_set(requirements, '$.mappings.weeklyMaterial', '113027') WHERE id = 'zhongli-r1'").run();
    await store.putInventory(user, "prosperity", [0, 0, 12]);
    await store.putInventory(user, "whopperflower-nectar", [0, 0, 9]);
    await store.putInventory(user, "mora", [450_000]);
    const before = await load();
    const save = (revision: number, items: unknown) => app.request("/api/weekly-bosses/inventory", {
      method: "PUT", body: JSON.stringify({ sourceId: "Signora", revision, items }),
    });
    const armor = { materialId: "113025", quantity: 1 };
    for (const invalid of [[], [armor, armor], [armor, { materialId: "mora", quantity: 2 }],
      [{ ...armor, quantity: -1 }], [{ ...armor, quantity: 0.5 }]]) {
      expect((await save(before.revision, invalid)).status).toBe(422);
    }
    expect((await load()).inventory).toEqual(before.inventory);
    const items = [armor, { materialId: "113027", quantity: 3 }];
    const response = await save(before.revision, items);
    expect(response.status).toBe(200);
    const saved = await response.json<BootstrapResponse>();
    expect(saved.revision).toBe(before.revision + 1);
    expect(saved.weekly).toEqual(before.weekly);
    expect(saved.today.spent).toBe(before.today.spent);
    expect(saved.inventory).toMatchObject({ "113025": [1], "113027": [3] });
    expect(saved.queue[0]!.estimate.allocationMissing["weekly-shogun"]).toEqual([0]);
    expect(saved.queue[1]!.estimate.allocationMissing["113027"]).toEqual([6]);
    expect((await save(before.revision, [{ ...armor, quantity: 0 }])).status).toBe(409);
    const other = await store.bootstrap({ ...user, id: "different" }) as BootstrapResponse;
    expect(other.inventory["113025"]).toBeUndefined();

    const character = { ...current, talents: [8, 9, 8] as [number, number, number] };
    const step = { character, revision: saved.revision };
    const preview = await store.useMaterials(user, id, { ...step, action: "preview" });
    expect(preview).toMatchObject({ canApply: true, materials: expect.arrayContaining([
      expect.objectContaining({ materialId: "weekly-shogun", spend: [0], weeklyConversions: [
        { from: "113025", to: "weekly-shogun", quantity: 1 }, { from: "113027", to: "weekly-shogun", quantity: 1 },
      ] }),
    ]) });
    expect((await load()).inventory).toEqual(saved.inventory);
    const used = await store.useMaterials(user, id, { ...step, action: "apply" }) as BootstrapResponse;
    expect(used.queue[0]).toMatchObject({ current: character, target });
    expect(used.inventory["113025"]).toBeUndefined();
    expect(used.inventory["113027"]).toEqual([2]);
    const restored = await store.useMaterials(user, id, { action: "undo", revision: used.revision }) as BootstrapResponse;
    expect(restored.inventory).toEqual(saved.inventory);
    expect(restored.queue).toEqual(saved.queue);
    const reset = await save(restored.revision, items.map(item => ({ ...item, quantity: 0 })));
    expect(reset.status).toBe(200);
    const cleared = await load();
    expect(cleared.inventory).toEqual({ ...before.inventory, "113027": [0] });
    expect(cleared.queue).toEqual(before.queue);
  } finally { await proxy.dispose(); }
}, 30_000);

it("charges shared discounts in claim order even without a plan and respects Empty Resin", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T10:00:00+07:00") });
    const user = { id: "manual", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(proxy.env.RESIN_DB);
    const load = async () => await store.bootstrap(user) as BootstrapResponse;
    const check = (s: BootstrapResponse, sourceId: string) =>
      store.taskCheck(user, { revision: s.revision, day: s.today.day, sourceId, checked: true });
    // The older Settings screen saved the starting amount without a week identifier.
    await load();
    await proxy.env.RESIN_DB.prepare("UPDATE user_settings SET remaining_discounted_claims = 2, updated_at = ? WHERE user_id = ?")
      .bind(new Date().toISOString(), user.id).run();
    expect((await load()).weekly.discountsLeft).toBe(2);
    await store.updateSettings(user, { remainingDiscountedClaims: 1 });
    const initial = await load();
    await check(initial, "Childe");
    const first = await load();
    expect(first.weekly.discountsLeft).toBe(0);
    expect(first.today.tasks).toMatchObject([{ checked: true, resin: 30, characterName: "Weekly Bosses", materialName: "Childe" }]);
    await check(first, "Signora");
    const second = await load();
    expect(second.today.spent).toBe(90);
    expect(second.weekly.bosses.find((b) => b.name === "Signora")?.claim?.resin).toBe(60);
    expect(second.queue).toHaveLength(0);
    expect(second.inventory).toEqual(initial.inventory);
    const day = initial.today.day;
    await store.setDailyResin(user, { day, revision: second.revision, empty: true });
    const empty = await load();
    await expect(check(empty, "Wolf of the North")).rejects.toMatchObject({ status: 409 });
    await store.taskCheck(user, { day, revision: empty.revision, id: first.today.tasks[0]!.id, checked: false });
    expect((await load()).today).toMatchObject({ spent: 60, resinEmpty: true });
    expect((await load()).weekly.discountsLeft).toBe(1);
    vi.setSystemTime(new Date("2026-12-28T04:00:00+07:00"));
    expect((await load()).weekly.discountsLeft).toBe(3);
  } finally { vi.useRealTimers(); await proxy.dispose(); }
}, 30000);

it("hides empty surplus inventory after completion and shows it again on undo", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    const db = proxy.env.RESIN_DB;
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(db);
    const load = async () => await store.bootstrap(user) as BootstrapResponse;
    await store.putInventory(user, "weekly-shogun", [0]);
    await store.putInventory(user, "prosperity", [0, 0, 0]);
    await store.putInventory(user, "104141", [0, 0, 0, 1]);
    const before = await load();
    expect(before.inventory["weekly-shogun"]).toEqual([0]);
    expect(before.inventory.prosperity).toEqual([0, 0, 0]);
    expect(before.inventoryItems.find(item => item.materialId === "weekly-shogun")?.needed[0]).toBeGreaterThan(0);

    const ids = ["demo-shenhe"];
    await store.planAction(user, { action: "complete", ids, revision: before.revision });
    const completed = await load();
    expect(completed.inventoryItems.map(item => item.materialId)).not.toContain("weekly-shogun");
    expect(completed.inventoryItems.map(item => item.materialId)).not.toContain("prosperity");
    expect(completed.inventory).not.toHaveProperty("weekly-shogun");
    expect(completed.inventory).not.toHaveProperty("prosperity");
    expect(completed.inventory["104141"]).toEqual([0, 0, 0, 1]);

    await store.planAction(user, { action: "undo", ids, revision: completed.revision });
    const restored = await load();
    expect(restored.inventory).toEqual(before.inventory);
    expect(restored.estimates).toEqual(before.estimates);
  } finally { await proxy.dispose(); }
}, 30000);

it("previews, spends and undoes partial character, talent and weapon upgrades as one account-scoped change", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    const db = proxy.env.RESIN_DB;
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(db);
    const app = createApiApp({ identity: async () => user, store });
    const load = async () => await store.bootstrap(user) as BootstrapResponse;
    const id = "demo-shenhe";
    const request = (revision: number, action: string, upgrade = {}, planId = id) =>
      app.request(`/api/character-plans/${planId}/materials`, { method: "POST", body: JSON.stringify({ revision, action, ...upgrade }) });
    const current = { level: 50, ascension: 2, talents: [1, 2, 1] as [number, number, number] };
    const weapon = (await load()).queue[0]!.weapon!;
    await store.updatePlan(user, id, { current, weapon: { ...weapon, currentLevel: 19, currentAscension: 0, refinement: 3 } });
    const step = { character: { level: 51, ascension: 3, talents: [2, 3, 2] }, weapon: { level: 20, ascension: 1 } };
    const partial = await load();
    expect((await request(partial.revision, "preview", step)).status).toBe(200);
    expect((await request(partial.revision, "apply", step)).status).toBe(422);
    expect((await load()).revision).toBe(partial.revision);

    const stock = {
      "character-xp": [80_000], "weapon-xp": [15_000], mora: [140_000], "whopperflower-nectar": [16, 16, 2],
      dragonheir: [10], qingxin: [22], shivada: [0, 6, 0, 1], prosperity: [12, 0, 0], guyun: [6, 0, 0, 0],
    };
    for (const [material, amounts] of Object.entries(stock)) await store.putInventory(user, material, amounts);
    const before = await load();
    const revision = before.revision;
    const preview = await request(revision, "preview", step);
    expect(await preview.json()).toMatchObject({ canApply: true, materials: expect.arrayContaining([
      expect.objectContaining({ materialId: "prosperity", required: [6, 2, 0], crafted: [0, 2, 0], spend: [12, 0, 0] }),
      expect.objectContaining({ materialId: "mora", spend: [128_055] }),
    ]) });
    for (const bad of [
      { character: current }, { character: { ...current, level: 49 } },
      { character: { ...current, talents: [1, 3, 1] } }, { character: { ...step.character, talents: [1, 10, 1] } },
      { character: current, weapon: { level: 21, ascension: 0 } }, { ...step, spend: {} },
    ]) expect((await request(revision, "apply", bad)).status).toBe(422);
    expect((await load()).inventory).toEqual(before.inventory);
    expect((await request(revision, "apply", step, "unknown")).status).toBe(404);
    const other = { ...user, id: "other" };
    await expect(store.useMaterials(other, id, { action: "apply", revision: 0, character: current })).rejects.toMatchObject({ status: 404 });

    const results = await Promise.all([request(revision, "apply", step), request(revision, "apply", step)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const changed = await load();
    expect(changed.revision).toBe(revision + 1);
    expect(changed.undoMaterialPlanId).toBe(id);
    expect(changed.queue[0]).toMatchObject({
      status: "in-progress", current: step.character, target: before.queue[0]!.target,
      weapon: { ...before.queue[0]!.weapon, currentLevel: 20, currentAscension: 1 },
    });
    expect(changed.queue[0]!.estimate.allocationRequired).not.toEqual(before.queue[0]!.estimate.allocationRequired);
    expect(changed.inventory).toMatchObject({
      "character-xp": [9_525], "weapon-xp": [400], mora: [11_945], "whopperflower-nectar": [1, 1, 2],
      dragonheir: [1], qingxin: [2], shivada: [0, 0, 0, 1], prosperity: [0, 0, 0], guyun: [1, 0, 0, 0],
    });
    await expect(store.useMaterials(other, id, { action: "undo", revision: changed.revision })).rejects.toMatchObject({ status: 409 });
    expect((await request(changed.revision, "undo", {}, "demo-zhongli")).status).toBe(409);
    expect((await request(changed.revision, "undo")).status).toBe(200);
    const restored = await load();
    expect(restored.queue).toEqual(before.queue);
    expect(restored.inventory).toEqual(before.inventory);
    expect(restored.undoMaterialPlanId).toBeUndefined();
    expect((await request(changed.revision, "undo")).status).toBe(409);

    const weaponOnly = { character: current, weapon: { level: 20, ascension: 0 } };
    expect((await request(restored.revision, "apply", weaponOnly)).status).toBe(200);
    const leveled = await load();
    expect(leveled.queue[0]).toMatchObject({ current, weapon: { currentLevel: 20, currentAscension: 0 } });
    expect(leveled.inventory).toEqual({ ...before.inventory, "weapon-xp": [400], mora: [138_540] });
    expect((await request(leveled.revision, "apply", { character: current, weapon: step.weapon })).status).toBe(200);
    const ascended = await load();
    expect(ascended.inventory).toMatchObject({ "weapon-xp": [400], mora: [128_540], guyun: [1, 0, 0, 0] });
    await store.putInventory(user, "mora", [999]);
    expect((await request(ascended.revision, "undo")).status).toBe(409);
    const later = await load();
    expect(later.inventory.mora).toEqual([999]);
    expect(later.undoMaterialPlanId).toBeUndefined();
    expect((await request(later.revision, "undo")).status).toBe(409);
  } finally { await proxy.dispose(); }
}, 35_000);

it("protects earlier reservations and verifies talent-only costs without automatically completing the plan", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    const db = proxy.env.RESIN_DB;
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(db);
    const load = async () => await store.bootstrap(user) as BootstrapResponse;
    const plan = (await load()).queue[0]!;
    const character = { ...plan.current, talents: [8, 9, 8] as [number, number, number] };
    const spend = (revision: number) => store.useMaterials(user, plan.id, { action: "apply", character, revision });
    await store.updatePlan(user, plan.id, { current: plan.current, target: character, targetWeaponInstanceId: null });
    await store.putInventory(user, "prosperity", [0, 0, 12]);
    await store.putInventory(user, "weekly-shogun", [2]);
    await store.putInventory(user, "whopperflower-nectar", [0, 0, 9]);
    await store.putInventory(user, "mora", [450_000]);
    await store.putQueue(user, { mode: "manual", ids: ["demo-zhongli", plan.id] });
    const reserved = await load();
    await expect(spend(reserved.revision)).rejects.toMatchObject({ status: 422 });
    expect((await load()).inventory).toEqual(reserved.inventory);

    await store.putQueue(user, { mode: "manual", ids: [plan.id] });
    const before = await load();
    await db.prepare("UPDATE requirement_sets SET active=0 WHERE id='shenhe-r1'").run();
    await expect(spend(before.revision)).rejects.toMatchObject({ status: 422 });
    await db.prepare("UPDATE requirement_sets SET active=1 WHERE id='shenhe-r1'").run();
    const result = await spend(before.revision) as BootstrapResponse;
    expect(result.queue[0]).toMatchObject({ id: plan.id, current: character, target: character, status: "in-progress", ready: true, weapon: null });
    expect(result.inventory.mora).toEqual([0]);
    expect(result.inventory.prosperity).toBeUndefined();
    await store.useMaterials(user, plan.id, { action: "undo", revision: result.revision });
    const restored = await load();
    expect(restored.inventory).toEqual(before.inventory);
    expect(restored.queue).toEqual(before.queue);
  } finally { await proxy.dispose(); }
}, 30_000);

it("checks tasks, completes and restores actual weapon instances without changing inventory in local D1", async () => {
  const root = await fixture();
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(root, "v3") } });
  try {
    const db = proxy.env.RESIN_DB;
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const store = createD1Store(db);
    const app = createApiApp({ identity: async () => user, store });
    const load = async () => await store.bootstrap(user) as BootstrapResponse;
    const request = (path: string, body: unknown, method = "POST") =>
      app.request(path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    const send = (action: PlanAction, ids: string[], revision: number) =>
      request("/api/character-plans/actions", { action, ids, revision });
    const initial = await load();
    const first = initial.queue.find((p) => p.id === "demo-shenhe")!;
    expect(first.changeMarker).toBeNull();
    const ids = [first.id];
    expect(first.ready).toBe(false);
    expect((await send("complete-ready", ids, initial.revision)).status).toBe(409);
    const task = initial.today.tasks[0]!;
    expect(task).toBeDefined();
    const check = { id: task.id, day: task.day, checked: true, revision: initial.revision };
    expect((await request("/api/daily-tasks", { ...check, day: "2000-01-01" }, "PUT")).status).toBe(409);
    expect((await request("/api/daily-tasks", check, "PUT")).status).toBe(200);
    expect((await request("/api/daily-tasks", check, "PUT")).status).toBe(200);
    expect((await send("complete", ids, initial.revision)).status).toBe(409);
    const logged = await load();
    expect(logged.today.spent).toBe(task.resin);
    expect(logged.queue.find((p) => p.id === task.planId)?.status).toBe("in-progress");
    await store.putQueue(user, { mode: "manual", ids: [...initial.queue].reverse().map((p) => p.id) });
    const reordered = await load();
    expect(reordered.today.tasks.filter((t) => t.id === task.id)).toMatchObject([{ checked: true }]);
    const inventory = async () => (await db.prepare("SELECT material_id, amounts FROM inventory WHERE user_id = ?").bind(user.id).all()).results;
    const stock = await inventory();
    const finish = await send("complete", ids, reordered.revision);
    expect(finish.status).toBe(200);
    const completed = await load();
    const done = completed.inactivePlans.find((p) => p.id === first.id)!;
    expect(done).toMatchObject({ status: "done", current: first.target, weapon: { instanceId: first.weapon!.instanceId, currentLevel: first.weapon!.targetLevel } });
    expect(done.completedAt).toBeTruthy();
    expect(completed.queue.some((p) => p.id === first.id)).toBe(false);
    expect(completed.today.spent).toBe(task.resin);
    expect((await send("undo", ids, completed.revision)).status).toBe(200);
    const restored = await load();
    expect(restored.queue.find((p) => p.id === first.id)).toMatchObject({ current: first.current, weapon: first.weapon });
    expect(await inventory()).toEqual(stock);
    expect((await request("/api/daily-tasks", { ...check, checked: false, revision: restored.revision }, "PUT")).status).toBe(200);
    expect((await load()).today.spent).toBe(0);

    // An unrelated user cannot check this user's tasks or complete their plans.
    const other = { id: "other", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    await expect(store.planAction(other, { action: "complete", ids, revision: 0 })).rejects.toMatchObject({ status: 404 });
    await expect(store.taskCheck(other, check)).rejects.toMatchObject({ status: 409 });

    await store.updatePlan(user, first.id, { current: first.target, weapon: {
      ...first.weapon!, currentLevel: first.weapon!.targetLevel, currentAscension: first.weapon!.targetAscension,
    } });
    const ready = await load();
    expect(ready.queue.find((p) => p.id === first.id)?.ready).toBe(true);
    const stale = await send("complete-ready", [first.id, "demo-zhongli"], ready.revision);
    expect(stale.status).toBe(409);
    expect((await load()).queue.some((p) => p.id === first.id)).toBe(true);
    expect((await send("complete-ready", ids, ready.revision)).status).toBe(200);
    expect((await send("reopen", ids, (await load()).revision)).status).toBe(200);
    expect((await load()).queue.find((p) => p.id === first.id)).toMatchObject({ status: "queued", current: first.target });
    expect(await inventory()).toEqual(stock);

    // A weapon-only goal is active. Owning the books is insufficient when non-Resin EXP is missing.
    const levelOne = { level: 1, ascension: 0, talents: [1, 1, 1] as [number, number, number] };
    await store.updatePlan(user, first.id, { current: levelOne, target: levelOne, intentTier: "wishlist",
      weapon: { ...first.weapon!, currentLevel: 1, currentAscension: 0, targetLevel: 2, targetAscension: 0 } });
    await store.putQueue(user, { mode: "manual", ids });
    const weaponOnly = (await load()).queue[0]!;
    expect(weaponOnly).toMatchObject({ id: first.id, status: "queued", ready: false, estimate: { expectedResin: 0 } });
    expect(weaponOnly.estimate.blockers.length).toBeGreaterThan(0);
    await store.putInventory(user, "weapon-xp", [100_000]);
    const enough = await load();
    expect(enough.queue[0]?.ready).toBe(true);
    await store.putInventory(user, "weapon-xp", [0]);
    expect((await send("complete-ready", ids, enough.revision)).status).toBe(409);
    expect((await load()).queue[0]?.ready).toBe(false);

    const second = initial.queue.find((p) => p.id === "demo-zhongli")!;
    await store.putInventory(user, "weapon-xp", [100_000]);
    await store.updatePlan(user, second.id, { current: second.target, targetWeaponInstanceId: null });
    const group = [first.id, second.id];
    const bulk = await load();
    expect((await send("complete-ready", group, bulk.revision)).status).toBe(200);
    expect((await load()).inactivePlans.filter((p) => group.includes(p.id) && p.status === "done")).toHaveLength(2);
    expect((await send("undo", group, (await load()).revision)).status).toBe(200);
    expect((await load()).queue).toEqual(bulk.queue);
  } finally { await proxy.dispose(); }
}, 35_000);

it("discovers new prerelease characters without creating plans or replacing verified data", async () => {
  const root = await fixture();
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(root, "v3") } });
  try {
    const db = proxy.env.RESIN_DB;
    let calls = 0;
    const provider: typeof fetch = async (url) => {
      calls++;
      if (typeof url !== "string") throw new Error("Expected a catalog URL");
      if (url.endsWith("version.json")) return Response.json({ version: "7.2.54", timestamp: "1", versions: ["7.2"] });
      return Response.json({ "10000063": { name: "Ignore this replacement" },
        ...(url.includes("7.2.54") ? { "99990001": { name: "Anastasya", version: "7.3" }, "99990002": { name: "Danica" } } : {}) });
    };
    const store = createD1Store(db);
    const user = { id: "dev:demo@resin.runway", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const before = await store.bootstrap(user) as BootstrapResponse;
    expect(await discoverCharacters(db, provider)).toEqual({ changed: true });
    expect(await discoverCharacters(db, provider)).toEqual({ changed: false });
    expect(calls).toBe(3);
    const after = await store.bootstrap(user) as BootstrapResponse;
    expect(after.queue).toEqual(before.queue);
    expect(after.inactivePlans).toEqual(before.inactivePlans);
    const rows = async () => (await db.prepare("SELECT name,release_state FROM characters WHERE id IN ('99990001','99990002') ORDER BY id").all()).results;
    const prerelease = await rows();
    expect(prerelease).toEqual([{ name: "Anastasya", release_state: "prerelease" }, { name: "Danica", release_state: "prerelease" }]);
    // Unsynced placeholder characters stay local without triggering live provider fetches while browsing.
    const unsyncedGuide = await getCharacterMaterialGuide(db, "99990001");
    expect(unsyncedGuide).toMatchObject({ name: "Anastasya", state: "prerelease", status: "unavailable", sourceUrl: null });
    const afterReading = await store.bootstrap(user) as BootstrapResponse;
    expect(afterReading.queue).toEqual(before.queue);
    expect(afterReading.inactivePlans).toEqual(before.inactivePlans);
    const levelOne = { level: 1, ascension: 0, talents: [1, 1, 1] as [number, number, number] };
    await store.createPlan(user, { characterId: "99990001", source: "manual", priority: "Later", intentTier: "wishlist", orderIndex: 0, current: levelOne, target: levelOne });
    const selected = await store.bootstrap(user) as BootstrapResponse;
    expect([...selected.queue, ...selected.inactivePlans].some((p) => p.name === "Danica")).toBe(false);
    const wish = selected.inactivePlans.find((p) => p.name === "Anastasya")!;
    expect(wish).toMatchObject({ status: "wishlist", ready: false });
    await store.updatePlan(user, wish.id, { target: { level: 20, ascension: 0, talents: [1, 1, 1] } });
    const unverified = (await store.bootstrap(user) as BootstrapResponse).queue.find((p) => p.id === wish.id)!;
    expect(unverified).toMatchObject({ status: "queued", ready: false, estimate: { expectedResin: 0 } });
    expect(unverified.estimate.blockers.length).toBeGreaterThan(0);
    expect(unverified.estimate.moraRequired).toBeUndefined();
    await db.prepare("UPDATE provider_sync_states SET last_success_at='2000', updated_at='2000' WHERE provider='lunaris-character-list'").run();
    expect(await discoverCharacters(db, async () => new Response("", { status: 503 }))).toEqual({ changed: false, offline: true });
    expect(await rows()).toEqual(prerelease);
    for (const version of ["7.3.50", "7.4.50"]) {
      await db.prepare("UPDATE provider_sync_states SET last_success_at='2000', updated_at='2000' WHERE provider='lunaris-character-list'").run();
      await discoverCharacters(db, async (url) => Response.json(typeof url === "string" && url.endsWith("version.json")
        ? { version, timestamp: "2", versions: [version] } : { "99990001": { name: "Anastasya" } }));
      const updated = (await store.bootstrap(user) as BootstrapResponse).queue.find((p) => p.id === wish.id)!;
      expect(updated).toMatchObject({ releaseVersion: "7.3", releaseState: "released", source: { placeholder: true } });
      expect(updated.estimate.expectedResin).toBe(0);
    }
    await db.prepare("UPDATE characters SET release_state='archived' WHERE id='99990002'").run();
    expect(await getCharacterMaterialGuide(db, "99990002")).toBeNull();
  } finally { await proxy.dispose(); }
}, 25_000);

it("discovers a new weekly boss, groups its drops across plans and backfills its real icon without a new manifest", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  try {
    const db = d1MasterDB(proxy.env.RESIN_DB), feed = lunarisFeed();
    const assets = memoryAssetStore(), store = createD1Store(proxy.env.RESIN_DB);
    const user = { id: "weekly-discovery", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const load = async () => await store.bootstrap(user) as BootstrapResponse;
    const sourceId = "monster:29991001", name = "New Challenge", icon = "UI_MonsterIcon_NewChallenge";
    const monster = { subType: "CODEX_SUBTYPE_BOSS", enName: name, icon };
    const rewards = [881001, 881002, 881003];
    const iconUrl = `https://api.lunaris.moe/data/assets/monstericon/${icon}.webp`;
    const requests: string[] = [];
    let hasArtwork = false;
    const fetcher: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      requests.push(url);
      if (/\.(webp|png)$/.test(url)) {
        if (url === iconUrl && !hasArtwork) return new Response(null, { status: 404 });
        return new Response(new Uint8Array([1]), { headers: { "content-type": "image/webp" } });
      }
      if (!url.includes("/data/7.4.0/")) return feed.fetcher(input, init);
      if (url.endsWith("monsterlist.json")) return Response.json({
        "29991001": monster, "29991002": monster,
        "23070101": { ...monster, subType: "CODEX_SUBTYPE_FATUI", enName: "Normal enemy" },
      });
      if (url.includes("/monster/")) return Response.json({
        ...monster, rewards: url.endsWith("/29991001.json") ? [...rewards, 202, 104319] : [],
      });
      const upstream = await feed.fetcher(input, init);
      if (url.endsWith("materiallist.json")) {
        const materials = await upstream.json<Record<string, unknown>>();
        for (const id of rewards) materials[id] = {
          enName: `Reward ${id}`, icon: `UI_ItemIcon_${id}`, enSources: ["Lv. 70+ New Challenge Challenge Reward"],
        };
        return Response.json(materials);
      }
      if (url.includes("/char/")) {
        const hero = await upstream.json<{ skills: { leveling: { weekly: Record<string, number> } } }>();
        hero.skills.leveling.weekly = { [url.endsWith("10000001.json") ? 881001 : 881002]: 18 };
        return Response.json(hero);
      }
      return upstream;
    };
    const sync = async () => {
      const { run } = await claimRun(db, "scheduled", "cron");
      await runMasterSync(db, run.id, { fetcher, assets });
    };
    Object.assign(feed.state, { preview: false, secondHero: true });
    await sync();
    expect((await load()).weekly.bosses.some((b) => b.sourceId === sourceId)).toBe(false);
    // The previous importer persisted an unconfirmed numeric drop ID as a claim.
    await proxy.env.RESIN_DB.prepare(`UPDATE materials SET metadata =
      json_set(json_remove(metadata, '$.source.monster'), '$.source.sourceId', '113') WHERE id = '113'`).run();
    expect((await load()).weekly.bosses.some((b) => b.sourceId === "113")).toBe(false);
    Object.assign(feed.state, { stamp: "new-patch", version: "7.4.50" });
    await sync();
    expect(requests.some((url) => url.includes("/7.4.50/monster") || url.endsWith("/23070101.json"))).toBe(false);
    expect(requests.filter((url) => url === iconUrl)).toHaveLength(1);
    const discovered = (await load()).weekly.bosses.find((b) => b.sourceId === sourceId)!;
    expect(discovered).toMatchObject({ name, artwork: `/api/assets/monster/${icon}` });
    expect(discovered.drops.map((d) => d.materialId)).toEqual(rewards.map(String));
    for (const characterId of ["10000001", "10000002"]) {
      await store.createPlan(user, { characterId, source: "manual", intentTier: "build", priority: "Next", orderIndex: 0,
        current: { level: 90, ascension: 6, talents: [6, 1, 1] }, target: { level: 90, ascension: 6, talents: [7, 1, 1] } });
    }
    const before = await load();
    const tasks = before.today.tasks.filter((t) => t.sourceId === sourceId);
    expect(tasks).toHaveLength(1);
    expect(activityName(tasks[0]!)).toBe("Weekly boss · New Challenge");
    const drops = [{ materialId: "881001", quantity: 1 }, { materialId: "881003", quantity: 2 }];
    await store.taskCheck(user, { day: before.today.day, revision: before.revision, id: tasks[0]!.id, checked: true, drops });
    requests.length = 0;
    feed.state.unchanged = true;
    hasArtwork = true;
    await sync();
    expect(await assets.get(`monster/${icon}`)).not.toBeNull();
    expect(requests).toEqual(["https://api.lunaris.moe/data/version.json", iconUrl]);
    const after = await load();
    expect(after.today.tasks.filter((t) => t.sourceId === sourceId)).toMatchObject([{ checked: true, drops }]);
    expect(after.inventory).toMatchObject({ "881001": [1], "881003": [2] });
    expect(after.queue.find((p) => p.characterId === "10000001")!.estimate.allocationMissing["881001"]?.[0] ?? 0).toBe(0);
    expect(after.weekly.bosses.find((b) => b.sourceId === sourceId)?.claim?.id).toBe(tasks[0]!.id);
    expect(after.weekly.discountsLeft).toBe(2);
    monster.enName = "Renamed Challenge";
    Object.assign(feed.state, { unchanged: false, stamp: "renamed" });
    await sync();
    const renamed = await load();
    expect(renamed.weekly.bosses.find((b) => b.sourceId === sourceId)).toMatchObject({
      name: monster.enName, claim: { id: tasks[0]!.id },
    });
    await store.taskCheck(user, { day: renamed.today.day, revision: renamed.revision, sourceId, checked: false });
    const undone = await load();
    expect(undone.inventory["881001"]).toEqual([0]);
    expect(undone.inventory["881003"]).toBeUndefined();
    expect(undone.weekly.discountsLeft).toBe(3);
    expect(undone.today.tasks.filter((t) => t.sourceId === sourceId)).toMatchObject([{ checked: false }]);
  } finally { await proxy.dispose(); }
}, 30000);

it("publishes a full master and its change report together under actual D1 restrictions", async () => {
  const root = await fixture();
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(root, "v3") } });
  try {
    const db = d1MasterDB(proxy.env.RESIN_DB), feed = lunarisFeed();
    const first = await claimRun(db,"manual","settings");
    await runMasterSync(db,first.run.id,{fetcher:feed.fetcher,force:true});
    const history=await syncHistory(db);
    expect(history.runs[0]).toMatchObject({status:"succeeded",result:"updated",trigger:"manual"});
    expect(history.runs[0]?.summary).toContainEqual({category:"Characters",action:"added",count:2,examples:["Prerelease Hero","Stable Hero"]});
    // Guides for both channels live in the master snapshot. Offline reads must never create a plan.
    const workerDb = proxy.env.RESIN_DB;
    const beforePlans = await workerDb.prepare("SELECT id,updated_at FROM character_plans ORDER BY id").all();
    const betaGuide = await getCharacterMaterialGuide(workerDb, "10000999");
    expect(betaGuide).toMatchObject({state:"prerelease",status:"preview",version:"7.0.50"});
    expect(betaGuide?.ascension[0]).toMatchObject({name:"Preview material 101",quantity:1,imageUrl:"/api/assets/item/UI_ItemIcon_101"});
    const releasedGuide = await getCharacterMaterialGuide(workerDb, "10000001");
    expect(releasedGuide).toMatchObject({state:"released",status:"verified",version:"7.0.0"});
    expect(releasedGuide?.ascension[0]).toMatchObject({name:"Material 101",imageUrl:"/api/assets/item/UI_ItemIcon_101"});
    expect(await workerDb.prepare("SELECT source_snapshot_id FROM requirement_sets WHERE entity_id='10000999' AND active=1").first()).toEqual({ source_snapshot_id:"lunaris:7.0.50:one:prerelease" });
    const afterPlans = await workerDb.prepare("SELECT id,updated_at FROM character_plans ORDER BY id").all();
    expect(afterPlans.results).toEqual(beforePlans.results);
    expect(await getCharacterMaterialGuide(workerDb, "99999999")).toBeNull();
    const store = createD1Store(workerDb);
    const user = { id:"preview-test", displayName: "Demo", provider: "DEV" as const, role: "user" as const };
    const current = { level:1, ascension:0, talents:[1,1,1] as [number,number,number] };
    const target = { level:90, ascension:6, talents:[10,10,10] as [number,number,number] };
    const { planId, state } = await store.createPlan(user,{ characterId:"10000999", source:"manual", intentTier:"build", priority:"Next", orderIndex:0, current, target }) as { planId:string; state:BootstrapResponse };
    expect(state.queue[0]).toMatchObject({
      releaseState: "prerelease",
      changeMarker: null,
      source: { placeholder: false },
      estimate: {
        completionDate: "",
        moraRequired: 7_050_030,
        allocationMissing: { "105": [46], "110": [9, 63, 114], "113095": [18], mora: [7_050_030] },
      },
    });
    expect(state.queue[0]?.estimate.expectedResin).toBeGreaterThan(0);
    expect(state.queue[0]?.estimate.blockers).toContain("boss-schedule-pending: weeklyBoss 113095");
    await workerDb.prepare("UPDATE requirement_sets SET change_marker='verified-provider-match' WHERE entity_id='10000999' AND active=1").run();
    const reloaded = await store.bootstrap(user) as BootstrapResponse;
    expect(reloaded.queue[0]?.changeMarker).toBeNull();
    expect(reloaded.queue[0]?.estimate.blockers).toEqual(state.queue[0]?.estimate.blockers);
    expect(state.today.tasks.some((task) => task.materialId === "113095")).toBe(false);
    expect(state.inventoryItems).toContainEqual(expect.objectContaining({ materialId:"113095", name:"Material #113095", needed:[18] }));
    await store.updatePlan(user,planId,{ target:{ ...target, talents:[6,6,6] } });
    expect((await store.bootstrap(user) as BootstrapResponse).queue[0]?.estimate.expectedResin).toBeGreaterThan(0);
    feed.state.unchanged=true;
    const second=await claimRun(db,"scheduled","cron");
    await runMasterSync(db,second.run.id,{fetcher:feed.fetcher});
    expect((await syncHistory(db)).runs[0]).toMatchObject({result:"unchanged",trigger:"scheduled",summary:[]});
    // On release the auxiliary name lookup returns HTTP 200 with an empty body.
    // The live cost set and newly available boss still belong to the existing plan.
    await store.updatePlan(user,planId,{ target });
    const saved = await workerDb.prepare("SELECT * FROM character_plans WHERE id=?").bind(planId).first();
    const stock = await workerDb.prepare("SELECT * FROM inventory ORDER BY user_id,material_id").all();
    for (const version of ["7.1.50", "7.2.50"]) {
      Object.assign(feed.state, { version, stamp: version, unchanged: false, promoted: true });
      const { run } = await claimRun(db,"scheduled","cron");
      await runMasterSync(db,run.id,{fetcher:feed.fetcher});
      const next = await store.bootstrap(user) as BootstrapResponse;
      const plan = next.queue.find((p) => p.id === planId)!;
      expect(plan).toMatchObject({ releaseState:"released", releaseVersion:"7.1", source:{placeholder:false},
        current, target, estimate:{ allocationMissing:{"113095":[18]}, moraRequired:7_050_030 } });
      expect(plan.estimate.expectedResin).toBeGreaterThan(0);
      expect(plan.estimate.blockers.join(" ")).not.toMatch(/missing-canonical|boss-schedule-pending/);
      expect(next.today.tasks.some((task) => task.materialId === "113095")).toBe(true);
      expect(await getCharacterMaterialGuide(workerDb,"10000999")).toMatchObject({status:"verified",state:"released"});
      const catalog = await store.catalogs() as CatalogResponse;
      expect(catalog.characters.find((c) => c.id === "10000999")).toMatchObject({ releaseVersion:"7.1", releaseState:"released" });
      expect(await workerDb.prepare("SELECT * FROM character_plans WHERE id=?").bind(planId).first()).toEqual(saved);
      expect((await workerDb.prepare("SELECT * FROM inventory ORDER BY user_id,material_id").all()).results).toEqual(stock.results);
    }
  } finally { await proxy.dispose(); }
},25_000);

it("verifies LINE OAuth, reserves one brief per day, handles signed blocks and links only fresh accounts", async()=>{
  const proxy = await getPlatformProxy<Env>({persist:{path:resolve(await fixture(),"v3")}});
  const db = proxy.env.RESIN_DB;
  const subject = "U"+"a".repeat(32);
  const origin = "https://example.test";
  const env = {...proxy.env,APP_ENV:"production",APP_ORIGIN:origin,LINE_LOGIN_CHANNEL_ID:"111",LINE_LOGIN_CHANNEL_SECRET:"test",
    LINE_MESSAGING_ACCESS_TOKEN:"test",LINE_MESSAGING_CHANNEL_SECRET:"test",ADMIN_ACCOUNT_IDENTIFIER:"LINE",ADMIN_ACCOUNT_ID:subject};
  const fetchMock = vi.spyOn(globalThis,"fetch");
  try {
    const start = await authRoute(new Request(origin+"/api/auth/login?returnTo=/inventory&connect=1"),env);
    const params = new URL(start.headers.get("Location")!).searchParams;
    expect(params.has("bot_prompt")).toBe(false);
    const url = origin+"/api/auth/callback?code=fake&state="+params.get("state")!;
    const callback = new Request(url,{headers:{cookie:start.headers.get("Set-Cookie")!.split(";")[0]!}});
    expect((await authRoute(new Request(url),env)).headers.get("Location")).toContain("failed");
    fetchMock.mockResolvedValueOnce(Response.json({access_token:"test",id_token:"test"}))
      .mockResolvedValueOnce(Response.json({sub:subject,nonce:params.get("nonce"),name:"Guest",iss:"https://access.line.me",aud:"111",exp:Date.now()/1000+600}));
    const reply = await authRoute(callback,env);
    expect(reply.headers.get("Location")).toBe("/inventory");
    expect(fetchMock.mock.calls.map(([, init]) => init?.redirect)).toEqual(["manual", "manual"]);
    const form = fetchMock.mock.calls[0]![1]!.body as URLSearchParams;
    expect(await digest(form.get("code_verifier")!)).toBe(params.get("code_challenge"));
    expect((await authRoute(callback,env)).headers.get("Location")).toContain("failed");
    const session = reply.headers.getSetCookie().find(value=>value.startsWith("__Host-rr="))!;
    expect(session).toContain("Secure; HttpOnly; SameSite=Lax");
    const req = new Request(origin+"/api/account",{headers:{cookie:session.split(";")[0]!}});
    const account = await resolveIdentity(req,env);
    expect(account.role).toBe("admin");
    expect((await resolveIdentity(req,{...env,ADMIN_ACCOUNT_ID:""})).role).toBe("user");
    const store = createD1Store(db);
    await store.bootstrap(account);
    const legacy = "dev:demo@resin.runway";
    expect(await db.prepare(legacyLink(legacy,subject,false)).first()).toBeTruthy();
    const signed = (type: "follow" | "unfollow", timestamp: number, secret = "test", userId = subject) => {
      const body = JSON.stringify({events:[{type,source:{type:"user",userId},timestamp}]});
      return new Request(origin,{method:"POST",body,headers:{"x-line-signature":createHmac("sha256",secret).update(body).digest("base64")}});
    };
    const followedAt = Date.now();
    expect((await webhook(signed("follow", followedAt, "wrong"), env)).status).toBe(403);
    await webhook(signed("follow", followedAt, "test", "U" + "b".repeat(32)), env);
    expect(await db.prepare("SELECT friend,enabled FROM line_accounts").first()).toEqual({friend:0,enabled:0});
    expect((await webhook(signed("follow", followedAt), env)).status).toBe(200);
    expect(await db.prepare("SELECT friend,enabled FROM line_accounts").first()).toEqual({friend:1,enabled:0});
    const change = await notifications(new Request(origin,{method:"PUT",body:JSON.stringify({enabled:true,time:"08:00"})}),env,account);
    const {nextAt} = await change.json<{nextAt:number}>();
    expect(nextAt).toBeGreaterThan(Date.now());
    fetchMock.mockReset().mockResolvedValueOnce(new Response(null,{status:503})).mockResolvedValueOnce(new Response(null,{status:409}));
    await dispatchBriefs(env,nextAt);
    await dispatchBriefs(env,nextAt);
    await dispatchBriefs(env,nextAt+300000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const keys = fetchMock.mock.calls.map(call=>new Headers(call[1]?.headers).get("X-Line-Retry-Key"));
    expect(keys[0]).toBeTruthy(); expect(keys[1]).toBe(keys[0]);
    expect(fetchMock.mock.calls[0]?.[1]?.body).toContain("No active plans");
    expect(await db.prepare("SELECT status,message FROM brief_deliveries").first()).toMatchObject({status:"accepted",message:null});
    fetchMock.mockResolvedValueOnce(new Response(null,{status:429}));
    await dispatchBriefs(env,nextAt+86400000);
    expect(await db.prepare("SELECT status FROM brief_deliveries ORDER BY day DESC LIMIT 1").first()).toMatchObject({status:"limited"});
    expect((await webhook(signed("unfollow", followedAt + 1, "wrong"),env)).status).toBe(403);
    expect((await webhook(signed("unfollow", followedAt + 1),env)).status).toBe(200);
    await webhook(signed("follow", followedAt), env);
    expect(await db.prepare("SELECT friend,enabled,next_at FROM line_accounts").first()).toEqual({friend:0,enabled:0,next_at:null});
    expect(await db.prepare(legacyLink(legacy,subject,true)).first()).toBeNull();
    const fresh = "U"+"b".repeat(32);
    await db.prepare("INSERT INTO users VALUES ('line:new','line:new','now','now')").run();
    await db.prepare("INSERT INTO line_accounts(subject,user_id,display_name) VALUES (?,'line:new','New')").bind(fresh).run();
    expect(await db.prepare(legacyLink(legacy,fresh,true)).first()).toEqual({linked:1});
    expect(await db.prepare(legacyLink(legacy,fresh,true)).first()).toBeNull();
    await authRoute(new Request(origin+"/api/auth/logout",{method:"POST",headers:{origin,"x-account":encodeURIComponent(account.id),cookie:req.headers.get("cookie")!}}),env);
    await expect(resolveIdentity(req,env)).rejects.toMatchObject({status:401});
    const login = await authRoute(new Request(origin + "/api/auth/login"), env);
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    fetchMock.mockClear().mockResolvedValueOnce(Response.redirect("https://other.test", 307));
    const rejected = await authRoute(new Request(origin + "/api/auth/callback?code=fake&state=" + state, {
      headers: { cookie: login.headers.get("Set-Cookie")!.split(";")[0]! },
    }), env);
    expect(rejected.headers.get("Location")).toBe("/?login=failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.lastCall?.[1]?.redirect).toBe("manual");
  } finally { fetchMock.mockRestore(); await proxy.dispose(); }
},30000);

it("checks the signed-in LINE profile and pushes an interactive test without scheduling a brief", async () => {
  const proxy = await getPlatformProxy<Env>({ persist: { path: resolve(await fixture(), "v3") } });
  const line = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network call"));
  try {
    const origin = "https://app.test", subject = "U" + "a".repeat(32), id = "dev:demo@resin.runway";
    const env = { ...proxy.env, APP_ORIGIN: origin, LINE_MESSAGING_CHANNEL_SECRET: "secret", LINE_MESSAGING_ACCESS_TOKEN: "test" };
    const db = env.RESIN_DB;
    const invoke = (action: string, headers: Record<string,string> = {}, extra = {}) => worker.fetch(
      new Request(origin + "/api/account/notifications", {
        method: "POST", body: JSON.stringify({ action, ...extra }),
        headers: { origin, "X-Account": encodeURIComponent(id), Cookie: "__Host-rr=test", ...headers },
      }) as Parameters<typeof worker.fetch>[0], env, {} as ExecutionContext,
    );
    expect((await invoke("send-test")).status).toBe(401);
    await db.prepare("INSERT INTO line_accounts(subject,user_id,display_name) VALUES(?,?,'Guest')").bind(subject,id).run();
    await db.prepare("INSERT INTO sessions VALUES(?,?,?)").bind(await digest("test"),id,Date.now()+60000).run();
    expect((await invoke("send-test", { origin: "https://other.test" })).status).toBe(403);
    expect((await invoke("send-test", { "X-Account": "other" })).status).toBe(401);
    expect((await invoke("send-test", { "X-Account": "" })).status).toBe(403);
    expect((await invoke("send-test", {}, { to: "someone-else" })).status).toBe(422);
    expect((await invoke("send-test")).status).toBe(409);
    expect(line).not.toHaveBeenCalled();

    const bot = { displayName: "P.A.I.M.O.N.", basicId: "@testbot" };
    for (const [active, endpoint, webhook] of [
      [true, origin + "/api/line/webhook", "active"],
      [false, origin + "/api/line/webhook", "off"],
      [true, "https://another.test", "wrong-url"],
    ] as const) {
      line.mockResolvedValueOnce(Response.json({ ...bot, userId: "private" }))
        .mockResolvedValueOnce(Response.json({ active, endpoint }));
      expect(await (await invoke("connect")).json()).toEqual({ ...bot, webhook });
    }
    expect(line.mock.calls.every(([, init]) => init?.redirect === "manual")).toBe(true);
    line.mockResolvedValueOnce(Response.json({ userId: subject, displayName: "Private" }));
    const check = await invoke("test-connection");
    expect(check.status).toBe(200);
    expect(await check.text()).not.toMatch(/Private|Uaaaa/);
    expect(line.mock.lastCall?.[0]).toBe("https://api.line.me/v2/bot/profile/" + subject);
    expect(line.mock.lastCall?.[1]?.redirect).toBe("manual");
    expect(await db.prepare("SELECT friend FROM line_accounts").first()).toEqual({ friend: 0 });
    line.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await invoke("test-connection")).status).toBe(502);
    line.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect((await invoke("test-connection")).status).toBe(409);

    await db.prepare("UPDATE line_accounts SET friend=1").run();
    const before = await db.prepare("SELECT * FROM line_accounts").first();
    line.mockClear().mockResolvedValueOnce(Response.json({}));
    expect((await invoke("send-test")).status).toBe(200);
    const [url, init] = line.mock.lastCall!;
    expect(url).toBe("https://api.line.me/v2/bot/message/push");
    expect(init?.redirect).toBe("manual");
    expect(JSON.parse(init!.body as string)).toMatchObject({ to: subject, messages: [{ type: "flex" }] });
    expect(init?.body).toContain("Test notification");
    expect(init?.body).toContain("Today’s farming");
    expect(init?.body).toContain("Buttons update your Dashboard");
    expect(init?.body).toContain("rr1t.");
    expect(await db.prepare("SELECT * FROM line_accounts").first()).toEqual(before);
    expect(await db.prepare("SELECT 1 FROM brief_deliveries").first()).toBeNull();
    env.LINE_TEST_LIMIT = { limit: async () => ({ success: false }) };
    expect((await invoke("send-test")).status).toBe(429);
    expect(line).toHaveBeenCalledTimes(1);
  } finally { line.mockRestore(); await proxy.dispose(); }
}, 30000);

it("restores cross-account including Undo and daily checks, rejects stale reviews and isolates both owners",async()=>{
  const proxy = await getPlatformProxy<Env>({persist:{path:resolve(await fixture(),"v3")}});
  try {
    const db=proxy.env.RESIN_DB, store=createD1Store(db);
    const a={id:"dev:demo@resin.runway",displayName:"A",provider:"DEV" as const,role:"admin" as const};
    const b={...a,id:"line:other",provider:"LINE" as const,role:"user" as const,displayName:"B"};
    const read = async (u:typeof a|typeof b) => await store.bootstrap(u) as BootstrapResponse;
    const original = await read(a);
    const check = original.today.tasks.find(t=>t.kind==="weeklyBoss")!;
    const drops = [{ materialId: check.materialId, quantity: 2 }];
    await store.taskCheck(a,{id:check.id,day:check.day,checked:true,revision:original.revision,drops});
    await store.planAction(a,{revision:(await read(a)).revision,action:"complete",ids:["demo-shenhe"]});
    await read(b);
    await db.prepare("INSERT INTO line_accounts(subject,user_id,display_name,friend,enabled,brief_time) VALUES ('B',?,'B',1,1,'09:30')").bind(b.id).run();
    const file = await exportBackup(db,a);
    const app=createApiApp({identity:async()=>b,store});
    const headers = {origin:"https://example.test","x-account":encodeURIComponent(b.id)};
    const path = "https://example.test/api/";
    expect((await app.request(path+"master-sync/runs")).status).toBe(403);
    expect((await app.request(path+"master-sync/runs",{method:"POST",headers})).status).toBe(403);
    expect((await app.request(path+"character-plans/demo-shenhe",{method:"DELETE",headers})).status).toBe(404);
    expect((await app.request(path+"character-plans/demo-shenhe",{method:"DELETE",headers:{...headers,"x-account":a.id}})).status).toBe(401);
    expect((await app.request(path+"character-plans/demo-shenhe",{method:"DELETE",headers:{...headers,origin:"https://other.test"}})).status).toBe(403);
    expect((await app.request(path+"queue",{method:"PUT",headers,body:JSON.stringify({mode:"manual",ids:["demo-shenhe"]})})).status).toBe(422);
    const review = async()=>{
      const response = await restoreBackup(db,b,{file},false);
      expect(response.status,await response.clone().text()).toBe(200);
      return response.json<BackupReview>();
    };
    const stale = await review();
    await store.updateSettings(b,{worldLevel:5});
    expect((await restoreBackup(db,b,{file,confirmation:{...stale,replace:true}},true)).status).toBe(409);
    await expect(restoreBackup(db,b,{file:{...file,weapons:[]}},false)).rejects.toMatchObject({status:422});
    const valid = await review();
    expect((await restoreBackup(db,b,{file,confirmation:{...valid,replace:true}},true)).status).toBe(200);
    const result = await read(b);
    const done = result.inactivePlans.find(p=>p.status==="done")!;
    expect(done.id).not.toBe("demo-shenhe");
    expect(result.today.spent).toBe(check.resin);
    expect(result.today.tasks.find(t=>t.checked)?.id).not.toBe(check.id);
    expect(result.today.tasks.find(t=>t.checked)?.drops).toEqual(drops);
    expect((await exportBackup(db,b)).inventory).toEqual(file.inventory);
    expect((await exportBackup(db,b)).notifications.preferences).toMatchObject({enabled:1,brief_time:"09:30"});
    await store.planAction(b,{revision:result.revision,action:"undo",ids:[done.id]});
    expect((await read(b)).queue.find(p=>p.id===done.id)?.weapon?.currentLevel)
      .toBe(original.queue.find(p=>p.id==="demo-shenhe")?.weapon?.currentLevel);
    const restored = await read(b);
    await store.taskCheck(b,{sourceId:check.sourceId,day:check.day,checked:false,revision:restored.revision});
    const baseline = original.inventory[check.materialId]?.[0] ?? 0;
    expect((await read(b)).inventory[check.materialId]?.[0] ?? 0).toBe(baseline);
    expect((await read(a)).inventory[check.materialId]?.[0]).toBe(baseline + 2);
    expect((await exportBackup(db,a)).plans).toEqual(file.plans);
  } finally { await proxy.dispose(); }
},30000);

it("checks LINE tasks only for the owner and current revision, replying without a second push",async()=>{
  const proxy=await getPlatformProxy<Env>({persist:{path:resolve(await fixture(),"v3")}});
  const fetchMock=vi.spyOn(globalThis,"fetch");
  try{
    const env={...proxy.env,APP_ORIGIN:"https://app.test",LINE_MESSAGING_CHANNEL_SECRET:"secret",LINE_MESSAGING_ACCESS_TOKEN:"test"};
    const db=env.RESIN_DB,store=createD1Store(db);
    const user={id:"dev:demo@resin.runway",provider:"LINE" as const,displayName:"Guest",role:"user" as const};
    const subject="U"+"a".repeat(32), other="U"+"b".repeat(32);
    const read=async()=>await store.bootstrap(user) as BootstrapResponse;
    const before=await read();
    await store.bootstrap({...user,id:"other"});
    for(const [owner,id] of [[subject,user.id],[other,"other"]])
      await db.prepare("INSERT INTO line_accounts(subject,user_id,display_name,friend,enabled) VALUES(?,?,'Guest',1,1)")
        .bind(owner,id).run();
    const findAction = (card: string, label: string) =>
      new RegExp('"label":"' + label + '","data":"([^"]+)"').exec(card)![1]!;
    const action = async (state: BootstrapResponse, test = false) =>
      findAction(JSON.stringify(await buildCard(env, subject, state, { test })), "Mark task done");
    const reply = () => fetchMock.mock.lastCall?.[1]?.body as string;
    const post=async(data:string,userId=subject,kind="user",secret="secret")=>{
      const body=JSON.stringify({events:[{type:"postback",timestamp:Date.now(),source:{type:kind,userId},
        replyToken:"mock-reply",postback:{data}}]});
      return webhook(new Request(env.APP_ORIGIN+"/api/line/webhook",{method:"POST",body,
        headers:{"x-line-signature":createHmac("sha256",secret).update(body).digest("base64")}}),env);
    };
    const postWithFeedback = async (data: string) => {
      const start = fetchMock.mock.calls.length;
      expect((await post(data)).status).toBe(200);
      const calls = fetchMock.mock.calls.slice(start);
      expect(calls.map(([url]) => url)).toEqual([
        "https://api.line.me/v2/bot/chat/loading/start", "https://api.line.me/v2/bot/message/reply",
      ]);
      expect(calls[0]?.[1]).toMatchObject({
        method: "POST", redirect: "manual", body: JSON.stringify({ chatId: subject, loadingSeconds: 20 }),
        headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      });
    };
    const button=await action(before);
    expect(button.length).toBeLessThan(300);
    expect(button).not.toContain(user.id);
    fetchMock.mockResolvedValue(Response.json({}));
    expect((await post(button,subject,"user","wrong")).status).toBe(403);
    await post(button,other);
    await post(button,subject,"group");
    await post(button.replace("rr1.","rr1.0"));
    expect(fetchMock).not.toHaveBeenCalled();
    const oldDay=await action({...before,today:{...before.today,day:"2000-01-01"}});
    await postWithFeedback(oldDay);
    expect((await read()).revision).toBe(before.revision);
    expect(fetchMock.mock.lastCall?.[1]?.body).toContain("Schedule changed");
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await postWithFeedback(button);
    const after=await read();
    const checked=after.today.tasks.filter(t=>t.checked);
    expect(checked).toHaveLength(1);
    expect(checked[0]?.kind).toBe("weeklyBoss");
    expect(after.weekly.discountsLeft).toBe(before.weekly.discountsLeft - 1);
    expect(after.weekly.bosses.find(b => b.sourceId === checked[0]?.sourceId)?.claim?.id).toBe(checked[0]?.id);
    expect(after.today.spent).toEqual(checked[0]!.resin);
    expect(after.queue.find(p=>p.id===checked[0]!.planId)?.status).toBe("in-progress");
    expect(after.inventory).toEqual(before.inventory);
    expect(fetchMock.mock.lastCall?.[0]).toBe("https://api.line.me/v2/bot/message/reply");
    expect(fetchMock.mock.lastCall?.[1]?.redirect).toBe("manual");
    expect(fetchMock.mock.lastCall?.[1]?.body).toContain("Checked · ");
    const undo = findAction(reply(), "Undo task");
    await post(button);
    expect((await read()).revision).toBe(after.revision);
    fetchMock.mockRejectedValueOnce(new Error("Loading API unavailable"));
    await postWithFeedback(undo);
    const undone = await read();
    expect(undone.today.spent).toBe(before.today.spent);
    expect(undone.weekly).toEqual(before.weekly);
    expect(reply()).toContain("Unchecked · ");
    await post(undo);
    expect((await read()).revision).toBe(undone.revision);

    await db.prepare("UPDATE line_accounts SET enabled=0 WHERE subject=?").bind(subject).run();
    fetchMock.mockClear();
    await post(button);
    await post(button.replace("rr1.", "rr1t."));
    expect(fetchMock).not.toHaveBeenCalled();
    const testButton = await action(undone, true);
    await postWithFeedback(testButton);
    expect(reply()).toContain("Test notification");
    expect((await read()).today.spent).toBe(after.today.spent);
    await post(findAction(reply(), "Undo task"));
    const empty = findAction(reply(), "Empty Resin");
    await postWithFeedback(empty);
    expect((await read()).today.resinEmpty).toBe(true);
    const restore = findAction(reply(), "Restore Resin");
    await postWithFeedback(restore);
    await post(empty);
    const restored = await read();
    expect(restored.today.resinEmpty).toBe(false);
    expect(restored.inventory).toEqual(before.inventory);
    expect(await db.prepare("SELECT enabled FROM line_accounts WHERE subject=?").bind(subject).first()).toEqual({enabled:0});
    await post(await action({...restored,today:{...restored.today,day:"2000-01-01"}}, true));
    expect(reply()).toContain("expired");
    expect(reply()).not.toContain("postback");
    await db.prepare("UPDATE line_accounts SET friend=0 WHERE subject=?").bind(subject).run();
    fetchMock.mockClear();
    await post(testButton);
    expect(fetchMock).not.toHaveBeenCalled();
  }finally{fetchMock.mockRestore();await proxy.dispose();}
},30000);
