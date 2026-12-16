import { fetchLunarisManifest, normalizeLunarisCatalogList } from "./lunaris";
import { debutMetadata } from "./character-release-versions";

const root = "https://api.lunaris.moe/data";
const provider = "lunaris-character-list";
const hour = 3_600_000;

/** Lightweight discovery only. Full provider sync still owns progression records. */
export async function discoverCharacters(db: D1Database, fetcher: typeof fetch = fetch) {
  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  // Share one attempt across all users and tabs. Retry failed / interrupted checks after 15 minutes.
  const claim = await db.prepare(`INSERT INTO provider_sync_states(provider, updated_at) VALUES (?, ?)
    ON CONFLICT(provider) DO UPDATE SET updated_at = excluded.updated_at
    WHERE updated_at < ? AND (last_success_at IS NULL OR last_success_at < ?)`)
    .bind(provider, timestamp, new Date(now - hour / 4).toISOString(), new Date(now - 6 * hour).toISOString()).run();
  if (!claim.meta.changes) return { changed: false };
  try {
    const signal = AbortSignal.timeout(12_000);
    const result = await fetchLunarisManifest((url, options) => fetcher(url, { ...options, signal }), `${root}/version.json`);
    if (result.status !== "updated") throw new Error("No version list");
    const { liveVersion, prereleaseVersion } = result.manifest;
    async function list(version: string) {
      if (!/^\d+\.\d+(?:\.\d+)?$/.test(version)) throw new Error("Unexpected version");
      const url = `${root}/${version}/charlist.json`;
      const result = await fetcher(url, { signal });
      if (!result.ok) throw new Error("Character list unavailable");
      const rows = normalizeLunarisCatalogList(await result.json(), version)
        .filter((row) => row.name.trim() && row.name !== row.stableId);
      if (!rows.length || rows.length > 1_000) throw new Error("Invalid character list");
      return rows.map((row) => ({ ...row, url }));
    }
    const [stable, preview] = await Promise.all([list(liveVersion), list(prereleaseVersion)]);
    const ids = new Set(stable.map((row) => row.stableId));
    const rows = [
      ...stable.map((row) => ({ ...row, state: "released", metadata: { placeholder: true, ...debutMetadata(row.stableId, liveVersion) } })),
      ...preview.filter((row) => !ids.has(row.stableId)).map((row) => ({ ...row, state: "prerelease", metadata: { placeholder: true } })),
    ];
    // Do not replace verified snapshots, touch plans, or infer costs from a name and portrait.
    const [write] = await db.batch([
      db.prepare(`INSERT INTO characters (id, name, release_state, version, asset_url, source_stamp,
          source_url, metadata, created_at, updated_at)
        SELECT json_extract(value,'$.stableId'), json_extract(value,'$.name'), json_extract(value,'$.state'),
          json_extract(value,'$.version'), json_extract(value,'$.assetUrl'), ?2,
          json_extract(value,'$.url'), value->'metadata', ?3, ?3 FROM json_each(?1) WHERE true
        ON CONFLICT(id) DO UPDATE SET name=excluded.name, release_state=excluded.release_state,
          metadata=json_patch(excluded.metadata,characters.metadata),
          version=excluded.version, asset_url=excluded.asset_url, source_url=excluded.source_url, updated_at=excluded.updated_at
        WHERE characters.source_stamp = ?2 AND characters.source_snapshot_id IS NULL
          AND (characters.release_state != 'released' OR excluded.release_state = 'released')`)
        .bind(JSON.stringify(rows), provider, timestamp),
      db.prepare("UPDATE provider_sync_states SET last_success_at = ?, last_error = NULL WHERE provider = ?").bind(timestamp, provider),
    ]);
    return { changed: !!write?.meta.changes };
  } catch {
    await db.prepare("UPDATE provider_sync_states SET last_error = ? WHERE provider = ?")
      .bind("Character discovery unavailable. Showing the saved catalog.", provider).run();
    return { changed: false, offline: true };
  }
}
