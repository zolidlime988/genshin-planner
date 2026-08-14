import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it } from "vitest";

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
