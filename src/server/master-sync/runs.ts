import { isSyncActive, nextSyncTime, type SyncHistory, type SyncRun, type SyncStart } from "../../shared/master-sync";
import { sql, type MasterDB } from "./db";

const fields = `id, trigger, origin, status, result, stage, started_at AS startedAt, finished_at AS finishedAt,
  live_version AS liveVersion, prerelease_version AS prereleaseVersion, summary, error`;
type Stored = Omit<SyncRun, "summary"> & { summary: string };
const read = (row: Stored): SyncRun => ({ ...row, summary: JSON.parse(row.summary) as SyncRun["summary"] });
export const stamp = () => new Date().toISOString();
const active = "status IN ('queued','running')";
const expired = "The sync stopped before activation. The previous master data was kept.";

async function recover(db: MasterDB) {
  const cutoff = new Date(Date.now() - 60 * 60_000).toISOString();
  const stale = await db.rows<{ id: string }>(sql(`SELECT id FROM master_sync_runs WHERE ${active} AND touched_at < ?`, cutoff));
  if (!stale.length) return;
  await db.write([
    sql(`UPDATE master_sync_runs SET status='failed',result='error',error=?,finished_at=?,stage='Interrupted' WHERE ${active} AND touched_at < ?`, expired, stamp(), cutoff),
    sql("DELETE FROM master_sync_stage WHERE run_id IN (SELECT id FROM master_sync_runs WHERE status='failed')"),
  ]);
}

export async function syncHistory(db: MasterDB, cursor: string | null = null): Promise<SyncHistory> {
  await recover(db);
  const list = cursor ? sql(`SELECT ${fields} FROM master_sync_runs WHERE (started_at,id) <
    (SELECT started_at,id FROM master_sync_runs WHERE id=?) ORDER BY started_at DESC,id DESC LIMIT 11`, cursor)
    : sql(`SELECT ${fields} FROM master_sync_runs ORDER BY started_at DESC,id DESC LIMIT 11`);
  const [rows, running, state] = await Promise.all([
    db.rows<Stored>(list), db.rows<Stored>(sql(`SELECT ${fields} FROM master_sync_runs WHERE ${active}`)),
    db.rows<{ last: string | null }>(sql("SELECT last_success_at AS last FROM provider_sync_states WHERE provider='lunaris'")),
  ]);
  const runs = rows.slice(0, 10).map(read);
  return { runs, active: running[0] ? read(running[0]) : null, latestSuccess: state[0]?.last ?? null,
    next: rows.length > 10 ? runs.at(-1)!.id : null, nextScheduledAt: nextSyncTime(Date.now()) };
}

export async function claimRun(db: MasterDB, trigger: SyncRun["trigger"], origin: SyncRun["origin"], id: string = crypto.randomUUID()): Promise<SyncStart> {
  await recover(db);
  const now = stamp();
  const created = await db.rows<Stored>(sql(`INSERT INTO master_sync_runs(id, trigger, origin, status, stage, started_at, touched_at)
    VALUES (?,?,?,'queued','Waiting to start',?,?) ON CONFLICT DO NOTHING RETURNING ${fields}`, id, trigger, origin, now, now));
  if (created[0]) return { run: read(created[0]), joined: false };
  const [existing] = await db.rows<Stored>(sql(`SELECT ${fields} FROM master_sync_runs WHERE id=? OR ${active}
    ORDER BY (id=?) DESC LIMIT 1`, id, id));
  if (existing) return { run: read(existing), joined: true };
  // The other run finished between the unique-index conflict and the read.
  const [last] = await db.rows<Stored>(sql(`SELECT ${fields} FROM master_sync_runs ORDER BY started_at DESC,id DESC LIMIT 1`));
  if (!last) throw new Error("The sync request could not be recorded.");
  return { run: read(last), joined: true };
}
export async function progress(db: MasterDB, id: string, stage: string) {
  const rows = await db.rows(sql(`UPDATE master_sync_runs SET status='running',stage=?,touched_at=? WHERE id=? AND ${active} RETURNING id`, stage, stamp(), id));
  if (!rows.length) throw new Error("The sync is no longer active.");
}
export async function failRun(db: MasterDB, id: string, message: string) {
  const now = stamp();
  await db.write([
    sql(`INSERT INTO provider_sync_states(provider,last_error,updated_at)
      SELECT 'lunaris',?1,?2 WHERE EXISTS (SELECT 1 FROM master_sync_runs WHERE id=?3 AND ${active})
      ON CONFLICT(provider) DO UPDATE SET last_error=excluded.last_error,updated_at=excluded.updated_at`, message, now, id),
    sql(`UPDATE master_sync_runs SET status='failed',result='error',error=?,finished_at=?,touched_at=? WHERE id=? AND ${active}`, message, now, now, id),
    sql("DELETE FROM master_sync_stage WHERE run_id=?", id),
  ]);
}

export async function launchSync(db: MasterDB, dispatch: (id: string) => Promise<unknown>, trigger: SyncRun["trigger"], slot?: number): Promise<SyncStart> {
  const key = trigger === "scheduled" && slot !== undefined ? `cron-${Math.floor(slot / 60_000)}` : crypto.randomUUID();
  const claimed = await claimRun(db, trigger, trigger === "scheduled" ? "cron" : "settings", key);
  if (!claimed.joined && isSyncActive(claimed.run)) {
    try { await dispatch(claimed.run.id); }
    catch {
      const msg = "The background job could not start. Retry when the workflow is available.";
      await failRun(db, claimed.run.id, msg);
      return { joined: false, run: { ...claimed.run, status: "failed", result: "error", error: msg, finishedAt: stamp() } };
    }
  }
  return claimed;
}
