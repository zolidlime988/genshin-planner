import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { lunarisFeed, syncTestDB } from "../../test/master-sync-fixtures";
import { syncCli } from "../../../scripts/master-sync-cli";
import { syncHistory } from "../master-sync/runs";

vi.mock("node:child_process", () => { const execFileSync = vi.fn(); return { default: { execFileSync }, execFileSync }; });

it("runs the CLI against only the selected local database and records the same verified changes", async () => {
  const { sqlite, db } = syncTestDB(), feed = lunarisFeed(), calls: string[][] = [];
  vi.mocked(execFileSync).mockImplementation(((_bin: string, args: string[]) => {
    calls.push(args);
    if (args.includes("--command")) return JSON.stringify([{ results: sqlite.prepare(args[args.indexOf("--command")+1]!).all() }]);
    const batch = readFileSync(args[args.indexOf("--file")+1]!,"utf8");
    expect(batch).not.toMatch(/\b(?:BEGIN|COMMIT)\b/);
    sqlite.exec("BEGIN"); try { sqlite.exec(batch); sqlite.exec("COMMIT"); } catch(error) { sqlite.exec("ROLLBACK"); throw error; } return "";
  }) as typeof execFileSync);
  await expect(syncCli({local:true,persistTo:"/tmp/fixture"},{fetcher:feed.fetcher})).resolves.toMatchObject({result:"updated"});
  expect(calls.length).toBeGreaterThan(1);
  for (const call of calls) {
    expect(call).toContain("RESIN_DB"); expect(call).toContain("--local"); expect(call).toContain("/tmp/fixture"); expect(call).not.toContain("--remote");
  }
  const { runs } = await syncHistory(db);
  expect(runs).toHaveLength(1); expect(runs[0]).toMatchObject({origin:"cli",trigger:"manual",status:"succeeded"});
  sqlite.close();
});

it("dry runs verify without touching D1, including the audit history", async () => {
  const feed = lunarisFeed(), database = vi.fn(() => { throw new Error("Unexpected database access"); });
  await expect(syncCli({local:false,dryRun:true},{fetcher:feed.fetcher,database})).resolves.toMatchObject({ dryRun:true,stable:expect.stringContaining("characters 1/1") });
  expect(database).not.toHaveBeenCalled();
  await expect(syncCli({local:false},{fetcher:feed.fetcher})).rejects.toThrow("D1_DATABASE_ID");
});
