import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SyncChange } from "../src/shared/master-sync";
import { type MasterDB, type Command, sql } from "../src/server/master-sync/db";
import { claimRun } from "../src/server/master-sync/runs";
import { runMasterSync, type RunOptions } from "../src/server/master-sync/runner";
import { manifestUrl, prepareSnapshot, timedFetch } from "../src/server/master-sync/source";
import { fetchLunarisManifest } from "../src/server/providers/lunaris";

export type CliOptions = { local: boolean; target?: string; persistTo?: string; force?: boolean; dryRun?: boolean; url?: string };
export function renderCommand(command: Command) {
  let next = 0;
  return command.sql.replace(/\?(\d*)/g, (_, n: string) => {
    const value = command.values[n ? Number(n)-1 : next++];
    if (value === undefined) throw new Error("Missing SQL parameter");
    return typeof value === "string" ? "'" + value.replaceAll("'", "''") + "'" : value === null ? "NULL" : String(value);
  });
}
export function wranglerDB(options: CliOptions): MasterDB {
  const target = options.target || (options.local ? "RESIN_DB" : null);
  if (!target) throw new Error("D1_DATABASE_ID is required for a non-dry-run remote provider sync");
  const scope = options.local ? ["--local", ...(options.persistTo ? ["--persist-to", options.persistTo] : [])] : ["--remote"];
  const execute = (args: string[]) => execFileSync("bun", ["x","--no-install","wrangler","d1","execute",target,...scope,...args],
    { encoding: "utf8", env: process.env, maxBuffer: 8 * 1024 * 1024 });
  return {
    rows: <T>(cmd: Command) => Promise.resolve((JSON.parse(execute(["--command",renderCommand(cmd),"--json"])) as { results: T[] }[])[0]?.results ?? []),
    write: (commands) => {
      if (!commands.length) return Promise.resolve();
      const folder = mkdtempSync(join(tmpdir(),"resin-runway-sync-")), file = join(folder,"batch.sql");
      try { writeFileSync(file, commands.map((c) => renderCommand(c) + ";").join("\n")); execute(["--file",file]); }
      finally { rmSync(folder,{ recursive: true, force: true }); }
      return Promise.resolve();
    },
  };
}
export async function syncCli(options: CliOptions, deps: Pick<RunOptions, "fetcher" | "assets"> & { database?: () => MasterDB } = {}) {
  const fetcher = deps.fetcher ?? timedFetch, url = options.url ?? manifestUrl;
  if (options.dryRun) {
    const update = await fetchLunarisManifest(fetcher,url);
    if (update.status !== "updated") throw new Error("Expected the full Lunaris manifest for dry run");
    const prepared = await prepareSnapshot(update.manifest,fetcher);
    return { dryRun: true, stable: prepared.stableVerification, prerelease: prepared.prereleaseVerification };
  }
  const db = deps.database ? deps.database() : wranglerDB(options);
  const claimed = await claimRun(db,"manual","cli");
  if (claimed.joined) return { runId: claimed.run.id, joined: true, status: claimed.run.status };
  await runMasterSync(db, claimed.run.id, { fetcher, url, force: !!options.force, ...(deps.assets ? { assets: deps.assets } : {}) });
  const [run] = await db.rows<{ status: string; result: string; summary: string }>(sql("SELECT status,result,summary FROM master_sync_runs WHERE id=?",claimed.run.id));
  return { runId: claimed.run.id, status: run?.status, result: run?.result, changes: JSON.parse(run?.summary ?? "[]") as SyncChange[] };
}
