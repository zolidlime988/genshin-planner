import type { AssetStore } from "../assets/store";
import { fetchLunarisManifest, type FetchLike } from "../providers/lunaris";
import { activate, stageRows, unchanged } from "./activation";
import { syncAssetsForStage, syncAssetsFromDb } from "./assets";
import { type MasterDB, sql } from "./db";
import { failRun, progress } from "./runs";
import { inline, manifestUrl, prepareSnapshot, progressionRevision, timedFetch, type Checkpoint } from "./source";

export type RunOptions = { fetcher?: FetchLike; step?: Checkpoint; url?: string; force?: boolean; assets?: AssetStore };
export async function runMasterSync(db: MasterDB, id: string, options: RunOptions = {}) {
  const { step = inline, fetcher = timedFetch, url = manifestUrl, assets } = options;
  const checked: Checkpoint = (name, work) => step(name, async () => { await progress(db,id,name); return work(); });
  const succeeded = async () => (await db.rows(sql("SELECT id FROM master_sync_runs WHERE id=? AND status='succeeded'", id))).length > 0;
  try {
    const update = await checked("Checking the Lunaris manifest", async () => {
      const [state] = await db.rows<{ etag: string | null; lastModified: string | null; stamp: string; live: string; preview: string }>(sql(`SELECT p.etag,p.last_modified AS lastModified,s.source_stamp AS stamp,s.version AS live,b.version AS preview
        FROM provider_sync_states p JOIN provider_snapshots s ON s.id=p.active_snapshot_id AND s.state='active'
        JOIN provider_snapshots b ON b.provider=p.provider AND b.channel='prerelease' AND b.state='active'
        WHERE p.provider='lunaris' AND s.source_url=? AND b.verification LIKE ?
          AND s.verification NOT LIKE '%; pending weekly sources:%'
          AND NOT EXISTS (SELECT 1 FROM characters c WHERE c.source_snapshot_id IN (s.id,b.id)
            AND c.release_state!='archived' AND c.material_guide IS NULL)`, url, `${progressionRevision};%`));
      const previous = !options.force && state ? { ...(state.etag ? { etag: state.etag } : {}), ...(state.lastModified ? { lastModified: state.lastModified } : {}) } : undefined;
      const result = await fetchLunarisManifest(fetcher, url, previous);
      if (result.status === "unchanged" && !previous?.etag && !previous?.lastModified) throw new Error("Unexpected HTTP 304 without an active master snapshot");
      // Some CDNs return 200 for a conditional GET. Trust matching validators
      // only when both published channel versions and the manifest stamp also match.
      if (!options.force && state && result.status === "updated" && (state.etag || state.lastModified) &&
        state.etag === result.etag && state.lastModified === result.lastModified && state.stamp === result.manifest.timestamp &&
        state.live === result.manifest.liveVersion && state.preview === result.manifest.prereleaseVersion) return { status: "unchanged" } as const;
      if (result.status === "updated") await db.write([sql("UPDATE master_sync_runs SET live_version=?,prerelease_version=? WHERE id=? AND status='running'",
        result.manifest.liveVersion, result.manifest.prereleaseVersion, id)]);
      return result;
    });
    if (update.status === "unchanged") {
      const assetResult = assets ? await syncAssetsFromDb(db, assets, fetcher, checked) : null;
      await step(assetResult?.change ? "Recording synced artwork" : "Recording unchanged master data", async () => {
        if (!await succeeded()) await unchanged(db, id, assetResult?.change ?? null);
        return true;
      });
      return;
    }
    const prepared = await prepareSnapshot(update.manifest,fetcher,checked);
    await checked("Staging verified master records", async () => { await stageRows(db,id,prepared.rows); return true; });
    const assetResult = assets ? await syncAssetsForStage(db, prepared.rows, assets, fetcher, checked) : null;
    await step("Publishing the verified master", async () => {
      if (!await succeeded()) { await progress(db,id,"Publishing the verified master"); await activate(db,id,update,url,prepared,assetResult?.change ?? null); }
      return true;
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    const detail = /^(Lunaris [\d.]+ catalog unavailable|Lunaris monster (?:detail|list)|Lunaris (?:manifest|detail|catalog list|material list) request failed|genshin-db (?:character|material) request failed|No released character requirements passed verification|A Lunaris catalog is empty|Invalid Lunaris version)/.test(reason)
      ? reason.slice(0,160) : "The provider data could not be fetched, verified, or saved.";
    await step("Recording sync failure", async () => { await failRun(db,id,detail); return false; });
    throw error;
  }
}
