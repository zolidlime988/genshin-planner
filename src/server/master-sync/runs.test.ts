import { expect, it, vi } from "vitest";
import { syncTestDB } from "../../test/master-sync-fixtures";
import { claimRun, failRun, launchSync, progress, syncHistory } from "./runs";
import { nextSyncTime } from "../../shared/master-sync";
import { unchanged } from "./activation";

it("joins overlapping callers, deduplicates delivered cron slots, and stores dispatch failures", async () => {
  const { db, sqlite } = syncTestDB(), dispatch = vi.fn(() => Promise.resolve());
  const slot = Date.parse("2026-12-03T00:17:00Z");
  const first = await launchSync(db,dispatch,"scheduled",slot);
  expect(first.run).toMatchObject({trigger:"scheduled",origin:"cron",status:"queued"});
  const manual = await launchSync(db,dispatch,"manual");
  expect(manual).toMatchObject({joined:true,run:{id:first.run.id}});
  await progress(db,first.run.id,"Checking lists"); await unchanged(db,first.run.id);
  expect(await launchSync(db,dispatch,"scheduled",slot)).toMatchObject({joined:true,run:{id:first.run.id,status:"succeeded"}});
  expect(dispatch).toHaveBeenCalledTimes(1);
  const failed = await launchSync(db,() => Promise.reject(new Error("private error")),"manual");
  expect(failed.run).toMatchObject({trigger:"manual",origin:"settings",status:"failed",result:"error"});
  expect(failed.run.error).not.toContain("private");
  expect((await syncHistory(db)).runs).toHaveLength(2);
  sqlite.close();
});

it("recovers interrupted jobs, prevents late activation and paginates without repeated rows", async () => {
  const { db, sqlite } = syncTestDB();
  const old = await claimRun(db,"manual","cli");
  await progress(db,old.run.id,"Checking lists");
  sqlite.prepare("UPDATE master_sync_runs SET touched_at='2000-01-01' WHERE id=?").run(old.run.id);
  const live = await claimRun(db,"scheduled","cron");
  expect(live.joined).toBe(false);
  await expect(unchanged(db,old.run.id)).rejects.toThrow("no longer active");
  await failRun(db,live.run.id,"Fixture");
  for (let i=0; i<11; i++) { const x=await claimRun(db,"manual","settings"); await failRun(db,x.run.id,"Fixture"); }
  const page = await syncHistory(db), older = await syncHistory(db,page.next);
  expect(page.runs).toHaveLength(10); expect(older.runs).toHaveLength(3); expect(older.next).toBeNull();
  expect(new Set([...page.runs,...older.runs].map((r)=>r.id)).size).toBe(13);
  expect([...page.runs,...older.runs].find((r)=>r.id===old.run.id)).toMatchObject({stage:"Interrupted",status:"failed",summary:[]});
  expect(nextSyncTime(Date.parse("2026-12-03T17:59:00Z"))).toBe("2026-12-03T18:17:00.000Z");
  expect(nextSyncTime(Date.parse("2026-12-03T18:17:00Z"))).toBe("2026-12-04T00:17:00.000Z");
  sqlite.close();
});
