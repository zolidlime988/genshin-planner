import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fetchGenshinDbCharacter, fetchGenshinDbMaterial } from "../src/server/providers/genshin-db";
import {
  extractLunarisCharacterCosts,
  extractLunarisWeaponCosts,
  fetchLunarisCatalogLists,
  fetchLunarisManifest,
  fetchLunarisMaterialList,
  verifyLunarisProgressionTotals,
  verifyLunarisWeaponProgressionTotals,
  type LunarisCharacterCosts,
  type LunarisMaterialListItem,
  type LunarisWeaponCosts,
} from "../src/server/providers/lunaris";
import { buildCharacterProgressionRecord, buildWeaponProgressionRecord, type ProviderMaterialRecord } from "../src/server/providers/progression-records";
import { deactivateUnverifiedRequirementsSql } from "../src/server/providers/sync-activation";
import { releasedDomainWeekdays } from "../src/server/providers/domain-schedule-master";
import { CRYO_TRAVELER_CHARACTER_ID, CRYO_TRAVELER_TALENT_BOOK_FAMILY_IDS, parseTravelerProfileId } from "../src/shared/traveler";

const dryRun = process.argv.includes("--dry-run") || process.env.SYNC_DRY_RUN === "true";
const local = process.argv.includes("--local") || process.env.SYNC_LOCAL === "true";
const force = process.argv.includes("--force") || process.env.SYNC_FORCE === "true";
const databaseId = process.env.D1_DATABASE_ID;
const localDatabase = process.env.LOCAL_D1_DATABASE ?? "RESIN_DB";
const localPersistTo = process.env.LOCAL_D1_PERSIST_TO;
const manifestUrl = process.env.LUNARIS_MANIFEST_URL ?? "https://api.lunaris.moe/data/version.json";
const lunarisRoot = "https://api.lunaris.moe";
const quote = (value: string | null): string => value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`;
const hash = (value: unknown): string => JSON.stringify(value).split("").reduce((sum, character) => ((sum * 31) + character.charCodeAt(0)) >>> 0, 2166136261).toString(16);
const concurrent = async <T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> => {
  const output: R[] = []; let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) { const index = cursor++; if (index >= items.length) return; output[index] = await work(items[index]!); }
  }));
  return output;
};

const wrangler = (args: string[]): string => {
  if (!local && (databaseId === undefined || databaseId.length === 0)) throw new Error("D1_DATABASE_ID is required for a non-dry-run remote provider sync");
  const target = local ? localDatabase : databaseId!;
  const scope = local ? ["--local", ...(localPersistTo === undefined ? [] : ["--persist-to", localPersistTo])] : ["--remote"];
  return execFileSync("bun", ["x", "--no-install", "wrangler", "d1", "execute", target, ...scope, ...args], { encoding: "utf8", env: process.env });
};
const readState = (): Readonly<{ etag?: string; lastModified?: string }> => {
  if (dryRun || force) return {};
  // Wrangler emits JSON for --json; absence of a state is a legitimate first sync.
  const raw = wrangler(["--command", "SELECT etag, last_modified AS lastModified FROM provider_sync_states WHERE provider = 'lunaris'", "--json"]);
  const parsed = JSON.parse(raw) as ReadonlyArray<{ results?: ReadonlyArray<{ etag?: string | null; lastModified?: string | null }> }>;
  const row = parsed[0]?.results?.[0];
  return { ...(row?.etag === undefined || row.etag === null ? {} : { etag: row.etag }), ...(row?.lastModified === undefined || row.lastModified === null ? {} : { lastModified: row.lastModified }) };
};
const writeTransaction = (sql: string): void => {
  const folder = mkdtempSync(join(tmpdir(), "resin-runway-sync-")); const file = join(folder, "activation.sql");
  // Wrangler executes each D1 SQL file atomically and rejects explicit
  // BEGIN/COMMIT statements, so the file itself is the transaction boundary.
  try { writeFileSync(file, sql); wrangler(["--file", file]); } finally { rmSync(folder, { recursive: true, force: true }); }
};

type ListEntry = Readonly<{ stableId: string; name: string; version: string; assetUrl: string | null; rarity: 3 | 4 | 5 | null; weaponType: string | null }>;
type Detail = Readonly<{ entry: ListEntry; channel: "stable" | "prerelease"; kind: "char" | "weapon"; detail: Record<string, unknown> | null; enrichment: Record<string, unknown> | null }>;
const detailUrl = (version: string, kind: "char" | "weapon", id: string): string => `${lunarisRoot}/data/${version}/en/${kind}/${id}.json`;
const fetchDetail = async (entry: ListEntry, version: string, channel: "stable" | "prerelease", kind: "char" | "weapon"): Promise<Detail> => {
  try {
    const response = await fetch(detailUrl(version, kind, entry.stableId), { headers: { "user-agent": "ResinRunway/1.0 (+provider sync)" } });
    if (!response.ok) return { entry, channel, kind, detail: null, enrichment: null };
    const detail: Record<string, unknown> = await response.json();
    if (kind === "weapon") return { entry, channel, kind, detail, enrichment: null };
    // Genshin-db is released-only enrichment. A provider failure keeps the catalog
    // searchable with a visible placeholder and no active requirement set.
    const traveler = parseTravelerProfileId(entry.stableId);
    const enrichment = channel === "stable" && traveler === null
      ? await fetchGenshinDbCharacter(fetch, entry.name).then((row) => row as unknown as Record<string, unknown>).catch(() => null)
      : traveler === null ? null : { provider: "lunaris", travelerElement: traveler.label };
    return { entry, channel, kind, detail, enrichment };
  } catch { return { entry, channel, kind, detail: null, enrichment: null }; }
};

try {
  const prior = readState();
  const result = await fetchLunarisManifest(fetch, manifestUrl, prior);
  if (result.status === "unchanged") console.log("Provider sync skipped: D1 validators produced HTTP 304; no large imports requested.");
  else {
    const timestamp = new Date().toISOString();
    const stableVersion = result.manifest.liveVersion;
    const prereleaseVersion = result.manifest.prereleaseVersion;
    const [stable, prerelease, materialList] = await Promise.all([
      fetchLunarisCatalogLists(fetch, lunarisRoot, stableVersion),
      fetchLunarisCatalogLists(fetch, lunarisRoot, prereleaseVersion),
      fetchLunarisMaterialList(fetch, lunarisRoot, stableVersion),
    ]);
    if (stable.characters.length === 0 || stable.weapons.length === 0) throw new Error("staging rejected: stable Lunaris list is empty");
    const stableCharacterIds = new Set(stable.characters.map((row) => row.stableId));
    const stableWeaponIds = new Set(stable.weapons.map((row) => row.stableId));
    const details = await concurrent([
      ...stable.characters.map((entry) => ({ entry, version: stableVersion, channel: "stable" as const, kind: "char" as const })),
      ...prerelease.characters.filter((entry) => !stableCharacterIds.has(entry.stableId)).map((entry) => ({ entry, version: prereleaseVersion, channel: "prerelease" as const, kind: "char" as const })),
      ...stable.weapons.map((entry) => ({ entry, version: stableVersion, channel: "stable" as const, kind: "weapon" as const })),
      ...prerelease.weapons.filter((entry) => !stableWeaponIds.has(entry.stableId)).map((entry) => ({ entry, version: prereleaseVersion, channel: "prerelease" as const, kind: "weapon" as const })),
    ], 8, ({ entry, version, channel, kind }) => fetchDetail(entry, version, channel, kind));
    // Released requirements use Task 2 canonical progression totals. Lunaris
    // supplies stable material ids while genshin-db verifies the released row
    // and domain calendar. Prerelease remains fail-closed until its aggregate
    // can be reconstructed exactly.
    const characterCandidates = details.flatMap((row): Array<Readonly<{ row: Detail; costs: LunarisCharacterCosts }>> => {
      if (row.kind !== "char" || row.channel !== "stable" || row.detail === null) return [];
      const isCryoTraveler = row.entry.stableId === CRYO_TRAVELER_CHARACTER_ID;
      if (row.enrichment === null || (parseTravelerProfileId(row.entry.stableId) !== null && !isCryoTraveler)) return [];
      const costs = extractLunarisCharacterCosts(row.detail);
      return costs !== null && verifyLunarisProgressionTotals(costs, { ignoreMora: true, characterId: row.entry.stableId }) ? [{ row, costs }] : [];
    });
    const weaponCandidates = details.flatMap((row): Array<Readonly<{ row: Detail; costs: LunarisWeaponCosts }>> => {
      if (row.kind !== "weapon" || row.channel !== "stable" || row.detail === null || row.entry.rarity === null) return [];
      const costs = extractLunarisWeaponCosts(row.detail, row.entry.rarity);
      return costs !== null && verifyLunarisWeaponProgressionTotals(costs, row.entry.rarity) ? [{ row, costs }] : [];
    });
    if (characterCandidates.length === 0) throw new Error("staging rejected: no released character detail/enrichment pairs verified");
    const materialCatalog = new Map<string, LunarisMaterialListItem>(materialList.map((row) => [row.stableId, row]));
    const firstId = (group: Readonly<Record<string, number>>): string | null => Object.keys(group).sort((left, right) => Number(left) - Number(right))[0] ?? null;
    const scheduledMaterialIds = new Set<string>();
    characterCandidates.forEach(({ row, costs }) => {
      if (row.entry.stableId === CRYO_TRAVELER_CHARACTER_ID) CRYO_TRAVELER_TALENT_BOOK_FAMILY_IDS.forEach((id) => scheduledMaterialIds.add(id));
      else { const id = firstId(costs.books); if (id !== null) scheduledMaterialIds.add(id); }
    });
    weaponCandidates.forEach(({ costs }) => { const id = firstId(costs.domain); if (id !== null) scheduledMaterialIds.add(id); });
    const scheduleRows = await concurrent([...scheduledMaterialIds], 6, async (materialId) => {
      const material = materialCatalog.get(materialId);
      if (material === undefined) return null;
      try {
        const enrichment = await fetchGenshinDbMaterial(fetch, material.name);
        if (enrichment.weekdays.length > 0) return { materialId, weekdays: enrichment.weekdays };
      } catch { /* Fall through to the released versioned master. */ }
      const fallback = releasedDomainWeekdays(stableVersion, materialId);
      return fallback === null ? null : { materialId, weekdays: fallback };
    });
    const weekdaysByMaterialId = new Map(scheduleRows.flatMap((row) => row === null ? [] : [[row.materialId, row.weekdays] as const]));
    const verifiedCharacters = characterCandidates.flatMap(({ row, costs }) => {
      const progression = buildCharacterProgressionRecord(costs, materialCatalog, weekdaysByMaterialId, { characterId: row.entry.stableId });
      return progression === null ? [] : [{ row, costs, progression }];
    });
    const verifiedWeapons = weaponCandidates.flatMap(({ row, costs }) => {
      const progression = buildWeaponProgressionRecord(costs, materialCatalog, weekdaysByMaterialId);
      return progression === null ? [] : [{ row, costs, progression }];
    });
    if (verifiedCharacters.length === 0) throw new Error("staging rejected: verified character requirements could not be mapped to material metadata");
    const stableSnapshotId = `lunaris:${stableVersion}:${result.manifest.timestamp}`;
    const prereleaseSnapshotId = `lunaris:${prereleaseVersion}:${result.manifest.timestamp}:prerelease`;
    const stableVerification = `lists+requirements:characters ${verifiedCharacters.length}/${stable.characters.length}; weapons ${verifiedWeapons.length}/${stable.weapons.length}`;
    const prereleaseDetails = details.filter((row) => row.channel === "prerelease" && row.detail !== null).length;
    const prereleaseVerification = `prerelease-lists+details:${prereleaseDetails}/${details.filter((row) => row.channel === "prerelease").length}; requirements-unverified`;
    const verifiedCharacterIds = new Set(verifiedCharacters.map(({ row }) => row.entry.stableId));
    const verifiedWeaponIds = new Set(verifiedWeapons.map(({ row }) => row.entry.stableId));
    const entrySql = details.map((row) => {
      const isCharacter = row.kind === "char";
      const active = row.channel === "stable" && (isCharacter ? verifiedCharacterIds.has(row.entry.stableId) : verifiedWeaponIds.has(row.entry.stableId));
      const traveler = parseTravelerProfileId(row.entry.stableId);
      const metadata = JSON.stringify({ detailHash: row.detail === null ? null : hash(row.detail), enrichmentHash: row.enrichment === null ? null : hash(row.enrichment), placeholder: !active, channel: row.channel, changeDetection: "stable-id+detail-hash", ...(traveler === null ? {} : { travelerElement: traveler.label, travelerAvatarId: traveler.avatarId }) });
      const releaseState = row.channel === "stable" ? "released" : "prerelease";
      const sourceSnapshotId = row.channel === "stable" ? stableSnapshotId : prereleaseSnapshotId;
      if (isCharacter) return `INSERT INTO characters (id,name,release_state,version,asset_url,source_stamp,source_url,source_snapshot_id,metadata,created_at,updated_at) VALUES (${quote(row.entry.stableId)},${quote(row.entry.name)},'${releaseState}',${quote(row.entry.version)},${quote(row.entry.assetUrl)},${quote(String(result.manifest.timestamp))},${quote(lunarisRoot)},${quote(sourceSnapshotId)},${quote(metadata)},${quote(timestamp)},${quote(timestamp)}) ON CONFLICT(id) DO UPDATE SET name=excluded.name,release_state=excluded.release_state,version=excluded.version,asset_url=excluded.asset_url,source_stamp=excluded.source_stamp,source_url=excluded.source_url,source_snapshot_id=excluded.source_snapshot_id,metadata=${local ? "json_patch(characters.metadata,excluded.metadata)" : "excluded.metadata"},updated_at=excluded.updated_at;`;
      const rarity = row.entry.rarity ?? 0;
      const weaponMetadata = JSON.stringify({ detailHash: row.detail === null ? null : hash(row.detail), placeholder: !active, channel: row.channel, changeDetection: "stable-numeric-id+detail-hash", rarityVerified: row.entry.rarity !== null });
      return `INSERT INTO weapons (id,name,rarity,weapon_type,asset_url,source_stamp,source_url,source_snapshot_id,metadata,created_at,updated_at) VALUES (${quote(row.entry.stableId)},${quote(row.entry.name)},${rarity},${quote(row.entry.weaponType ?? "unknown")},${quote(row.entry.assetUrl)},${quote(String(result.manifest.timestamp))},${quote(lunarisRoot)},${quote(sourceSnapshotId)},${quote(weaponMetadata)},${quote(timestamp)},${quote(timestamp)}) ON CONFLICT(id) DO UPDATE SET name=excluded.name,rarity=excluded.rarity,weapon_type=excluded.weapon_type,asset_url=excluded.asset_url,source_stamp=excluded.source_stamp,source_url=excluded.source_url,source_snapshot_id=excluded.source_snapshot_id,metadata=${local ? "json_patch(weapons.metadata,excluded.metadata)" : "excluded.metadata"},updated_at=excluded.updated_at;`;
    }).join("\n");
    const materialRecords = new Map<string, ProviderMaterialRecord>();
    const addMaterial = (row: ProviderMaterialRecord): void => {
      const existing = materialRecords.get(row.id);
      if (existing === undefined) { materialRecords.set(row.id, row); return; }
      materialRecords.set(row.id, {
        ...existing,
        imageUrl: existing.imageUrl ?? row.imageUrl,
        ...(existing.source === undefined && row.source !== undefined ? { source: row.source } : {}),
      });
    };
    verifiedCharacters.forEach(({ progression }) => progression.materials.forEach(addMaterial));
    verifiedWeapons.forEach(({ progression }) => progression.materials.forEach(addMaterial));
    const materialSourceUrl = `${lunarisRoot}/data/${stableVersion}/materiallist.json`;
    const materialSql = [...materialRecords.values()].map((row) => {
      const metadata = JSON.stringify({ imageUrl: row.imageUrl, ...(row.source === undefined ? {} : { source: row.source }), verification: "provider-id+canonical-source" });
      return `INSERT INTO materials (id,name,kind,source_stamp,source_url,source_snapshot_id,metadata,active,created_at,updated_at) VALUES (${quote(row.id)},${quote(row.name)},${quote(row.kind)},${quote(String(result.manifest.timestamp))},${quote(materialSourceUrl)},${quote(stableSnapshotId)},${quote(metadata)},1,${quote(timestamp)},${quote(timestamp)}) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,source_stamp=excluded.source_stamp,source_url=excluded.source_url,source_snapshot_id=excluded.source_snapshot_id,metadata=json_patch(materials.metadata,excluded.metadata),active=1,updated_at=excluded.updated_at;`;
    }).join("\n");
    const characterRequirementSql = verifiedCharacters.map(({ row, costs, progression }) => {
      const requirements = JSON.stringify({ mappings: progression.mappings, providerAggregate: costs, verification: "released-material-groups-match; provider-mora-recorded-not-used" });
      return `UPDATE requirement_sets SET active=0,updated_at=${quote(timestamp)} WHERE entity_kind='character' AND entity_id=${quote(row.entry.stableId)} AND active=1; INSERT INTO requirement_sets (id,entity_kind,entity_id,version,requirements,source_stamp,source_url,source_snapshot_id,change_marker,diff,active,created_at,updated_at) VALUES (${quote(`${row.entry.stableId}:${stableSnapshotId}`)},'character',${quote(row.entry.stableId)},${quote(row.entry.version)},${quote(requirements)},${quote(String(result.manifest.timestamp))},${quote(lunarisRoot)},${quote(stableSnapshotId)},'verified-provider-match','{}',1,${quote(timestamp)},${quote(timestamp)}) ON CONFLICT(id) DO UPDATE SET requirements=excluded.requirements,source_snapshot_id=excluded.source_snapshot_id,active=1,updated_at=excluded.updated_at;`;
    }).join("\n");
    const weaponRequirementSql = verifiedWeapons.map(({ row, costs, progression }) => {
      const requirements = JSON.stringify({ mappings: progression.mappings, providerAggregate: costs, verification: "released-weapon-material-groups-match" });
      return `UPDATE requirement_sets SET active=0,updated_at=${quote(timestamp)} WHERE entity_kind='weapon' AND entity_id=${quote(row.entry.stableId)} AND active=1; INSERT INTO requirement_sets (id,entity_kind,entity_id,version,requirements,source_stamp,source_url,source_snapshot_id,change_marker,diff,active,created_at,updated_at) VALUES (${quote(`${row.entry.stableId}:${stableSnapshotId}`)},'weapon',${quote(row.entry.stableId)},${quote(row.entry.version)},${quote(requirements)},${quote(String(result.manifest.timestamp))},${quote(lunarisRoot)},${quote(stableSnapshotId)},'verified-provider-match','{}',1,${quote(timestamp)},${quote(timestamp)}) ON CONFLICT(id) DO UPDATE SET requirements=excluded.requirements,source_snapshot_id=excluded.source_snapshot_id,active=1,updated_at=excluded.updated_at;`;
    }).join("\n");
    console.log(JSON.stringify({ dryRun, local, force, stableVersion, prereleaseVersion, stableCharacters: stable.characters.length, stableWeapons: stable.weapons.length, verifiedCharacters: verifiedCharacters.length, verifiedWeapons: verifiedWeapons.length, etag: result.etag, lastModified: result.lastModified }));
    if (!dryRun) writeTransaction(`INSERT INTO provider_snapshots (id,provider,channel,version,state,source_url,source_stamp,etag,last_modified,fetched_at,placeholder,payload,verification,created_at) VALUES (${quote(stableSnapshotId)},'lunaris','stable',${quote(stableVersion)},'staging',${quote(manifestUrl)},${quote(String(result.manifest.timestamp))},${quote(result.etag)},${quote(result.lastModified)},${quote(timestamp)},0,${quote(JSON.stringify(result.manifest))},${quote(stableVerification)},${quote(timestamp)}) ON CONFLICT(id) DO UPDATE SET state='staging',etag=excluded.etag,last_modified=excluded.last_modified,fetched_at=excluded.fetched_at,payload=excluded.payload,verification=excluded.verification;
INSERT INTO provider_snapshots (id,provider,channel,version,state,source_url,source_stamp,etag,last_modified,fetched_at,placeholder,payload,verification,created_at) VALUES (${quote(prereleaseSnapshotId)},'lunaris','prerelease',${quote(prereleaseVersion)},'staging',${quote(manifestUrl)},${quote(String(result.manifest.timestamp))},${quote(result.etag)},${quote(result.lastModified)},${quote(timestamp)},1,${quote(JSON.stringify(result.manifest))},${quote(prereleaseVerification)},${quote(timestamp)}) ON CONFLICT(id) DO UPDATE SET state='staging',etag=excluded.etag,last_modified=excluded.last_modified,fetched_at=excluded.fetched_at,payload=excluded.payload,verification=excluded.verification;
${entrySql}
${materialSql}
${characterRequirementSql}
${weaponRequirementSql}
${deactivateUnverifiedRequirementsSql("character", stable.characters.map((character) => character.stableId), verifiedCharacters.map(({ row }) => row.entry.stableId), timestamp)}
${deactivateUnverifiedRequirementsSql("weapon", stable.weapons.map((weapon) => weapon.stableId), verifiedWeapons.map(({ row }) => row.entry.stableId), timestamp)}
UPDATE characters SET release_state='archived',updated_at=${quote(timestamp)} WHERE release_state='prerelease' AND source_snapshot_id != ${quote(prereleaseSnapshotId)};
UPDATE provider_snapshots SET state='archived' WHERE provider='lunaris' AND state='active' AND id NOT IN (${quote(stableSnapshotId)},${quote(prereleaseSnapshotId)});
UPDATE provider_snapshots SET state='active',activated_at=${quote(timestamp)} WHERE id IN (${quote(stableSnapshotId)},${quote(prereleaseSnapshotId)});
INSERT INTO provider_sync_states (provider,etag,last_modified,active_snapshot_id,last_success_at,last_error,updated_at) VALUES ('lunaris',${quote(result.etag)},${quote(result.lastModified)},${quote(stableSnapshotId)},${quote(timestamp)},NULL,${quote(timestamp)}) ON CONFLICT(provider) DO UPDATE SET etag=excluded.etag,last_modified=excluded.last_modified,active_snapshot_id=excluded.active_snapshot_id,last_success_at=excluded.last_success_at,last_error=NULL,updated_at=excluded.updated_at;`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : "unknown sync failure"; console.error(`Provider sync failed: ${message}`);
  if (!dryRun && (local || databaseId !== undefined)) {
    const timestamp = new Date().toISOString(); writeTransaction(`INSERT INTO provider_sync_states (provider,last_error,updated_at) VALUES ('lunaris',${quote(message)},${quote(timestamp)}) ON CONFLICT(provider) DO UPDATE SET last_error=excluded.last_error,updated_at=excluded.updated_at;`);
  }
  process.exitCode = 1;
}
