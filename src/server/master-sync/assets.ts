import { assetKeyFromUrl, remoteCandidatesForAsset, VIRTUAL_MATERIAL_ICONS } from "../../shared/assets";
import type { SyncChange } from "../../shared/master-sync";
import type { CharacterMaterialGuide } from "../../shared/material-guide";
import type { AssetStore } from "../assets/store";
import type { FetchLike } from "../providers/lunaris";
import { weeklyMonsterIds } from "../providers/weekly-sources";
import { type MasterDB, sql } from "./db";
import { inline, type Checkpoint, type StageRow } from "./source";

export type AssetSyncResult = Readonly<{
  synced: number;
  skipped: number;
  failed: number;
  change: SyncChange | null;
}>;

type AssetCandidateMap = Map<string, string[]>;

const MAX_ASSET_BYTES = 10 * 1024 * 1024;
const BATCH_SIZE = 32;
const CONCURRENCY = 8;

function registerAssetUrl(target: AssetCandidateMap, url: string | null | undefined): void {
  const key = assetKeyFromUrl(url);
  if (!key) return;
  const candidates = remoteCandidatesForAsset(key, url);
  if (!candidates.length) return;
  const existing = target.get(key);
  if (!existing) {
    target.set(key, candidates);
    return;
  }
  for (const candidate of candidates) {
    if (!existing.includes(candidate)) existing.push(candidate);
  }
}

function registerGuideAssets(target: AssetCandidateMap, guide: CharacterMaterialGuide | null | undefined): void {
  if (!guide) return;
  registerAssetUrl(target, guide.artUrl);
  registerAssetUrl(target, guide.portraitUrl);
  for (const item of [...guide.ascension, ...guide.talents, ...guide.common]) {
    registerAssetUrl(target, item.imageUrl);
    if (!item.imageUrl && /^\d{1,12}$/.test(item.id)) {
      registerAssetUrl(target, `/api/assets/item/UI_ItemIcon_${item.id}`);
    }
  }
}

function registerFixedAssets(target: AssetCandidateMap): void {
  for (const icon of VIRTUAL_MATERIAL_ICONS.values()) {
    registerAssetUrl(target, `/api/assets/item/${icon}`);
  }
  for (const icon of weeklyMonsterIds.keys()) {
    registerAssetUrl(target, `/api/assets/monster/${icon}`);
  }
}

export async function collectAssetsFromDb(db: MasterDB): Promise<AssetCandidateMap> {
  const assets: AssetCandidateMap = new Map();
  registerFixedAssets(assets);

  const [characters, weapons, materials] = await Promise.all([
    db.rows<{ assetUrl: string | null; guide: string | null }>(
      sql("SELECT asset_url AS assetUrl, material_guide AS guide FROM characters WHERE release_state != 'archived'"),
    ),
    db.rows<{ assetUrl: string | null }>(
      sql("SELECT asset_url AS assetUrl FROM weapons WHERE COALESCE(json_extract(metadata, '$.channel'), '') != 'archived'"),
    ),
    db.rows<{ id: string; imageUrl: string | null; monsterIcon: string | null }>(
      sql(`SELECT id, json_extract(metadata, '$.imageUrl') AS imageUrl,
        json_extract(metadata, '$.source.monster.icon') AS monsterIcon FROM materials WHERE active = 1`),
    ),
  ]);

  for (const row of characters) {
    registerAssetUrl(assets, row.assetUrl);
    if (row.guide) {
      try {
        registerGuideAssets(assets, JSON.parse(row.guide) as CharacterMaterialGuide);
      } catch {
        // Ignore malformed legacy guide JSON when scanning assets.
      }
    }
  }
  for (const row of weapons) {
    registerAssetUrl(assets, row.assetUrl);
  }
  for (const row of materials) {
    if (row.monsterIcon) registerAssetUrl(assets, `/api/assets/monster/${row.monsterIcon}`);
    registerAssetUrl(assets, row.imageUrl);
    if (!row.imageUrl && /^\d{1,12}$/.test(row.id)) {
      registerAssetUrl(assets, `/api/assets/item/UI_ItemIcon_${row.id}`);
    }
  }
  return assets;
}

export function collectAssetsFromStageRows(rows: readonly StageRow[]): AssetCandidateMap {
  const assets: AssetCandidateMap = new Map();
  registerFixedAssets(assets);
  for (const row of rows) {
    if (row.kind === "character") {
      if (typeof row.data.assetUrl === "string") registerAssetUrl(assets, row.data.assetUrl);
      registerGuideAssets(assets, row.data.guide as CharacterMaterialGuide | undefined);
    } else if (row.kind === "weapon") {
      if (typeof row.data.assetUrl === "string") registerAssetUrl(assets, row.data.assetUrl);
    } else if (row.kind === "material") {
      const metadata = row.data.metadata as { imageUrl?: string | null; source?: { monster?: { icon: string } } } | undefined;
      const monsterIcon = metadata?.source?.monster?.icon;
      if (monsterIcon) registerAssetUrl(assets, `/api/assets/monster/${monsterIcon}`);
      registerAssetUrl(assets, metadata?.imageUrl);
      if (!metadata?.imageUrl && /^\d{1,12}$/.test(row.id)) {
        registerAssetUrl(assets, `/api/assets/item/UI_ItemIcon_${row.id}`);
      }
    }
  }
  return assets;
}

function inferContentType(response: Response, url: string): string | null {
  const header = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (header.startsWith("image/")) return header;
  // Reject obvious non-image error responses such as HTML or JSON.
  if (header.startsWith("text/") || header.includes("json") || header.includes("xml")) return null;
  if (/\.webp(?:[?#]|$)/i.test(url)) return "image/webp";
  if (/\.png(?:[?#]|$)/i.test(url)) return "image/png";
  if (/\.jpe?g(?:[?#]|$)/i.test(url)) return "image/jpeg";
  if (/\.avif(?:[?#]|$)/i.test(url)) return "image/avif";
  return null;
}

async function fetchAndStoreAsset(
  key: string,
  candidates: readonly string[],
  assets: AssetStore,
  fetcher: FetchLike,
): Promise<boolean> {
  for (const url of candidates) {
    try {
      const response = await fetcher(url);
      if (!response.ok) continue;
      const contentType = inferContentType(response, url);
      if (!contentType) continue;
      const body = await response.arrayBuffer();
      if (body.byteLength === 0 || body.byteLength > MAX_ASSET_BYTES) continue;
      await assets.put(key, body, contentType);
      return true;
    } catch {
      // Try next upstream candidate.
    }
  }
  return false;
}

export async function syncAssetSet(
  required: AssetCandidateMap,
  assets: AssetStore,
  fetcher: FetchLike,
  step: Checkpoint = inline,
): Promise<AssetSyncResult> {
  const plan = await step("Checking synced artwork", async () => {
    const existing = await assets.listKeys();
    const missing: Array<[string, string[]]> = [];
    let skipped = 0;
    for (const [key, candidates] of required) {
      if (existing.has(key)) skipped += 1;
      else missing.push([key, candidates]);
    }
    missing.sort(([left], [right]) => left.localeCompare(right));
    return { missing, skipped };
  });

  if (plan.missing.length === 0) {
    return { synced: 0, skipped: plan.skipped, failed: 0, change: null };
  }

  let synced = 0;
  let failed = 0;
  const examples: string[] = [];

  for (let i = 0; i < plan.missing.length; i += BATCH_SIZE) {
    const batch = plan.missing.slice(i, i + BATCH_SIZE);
    const label = `Syncing artwork · ${i + 1}–${Math.min(i + BATCH_SIZE, plan.missing.length)} of ${plan.missing.length}`;
    const outcome = await step(label, async () => {
      let batchSynced = 0;
      let batchFailed = 0;
      const batchExamples: string[] = [];
      for (let j = 0; j < batch.length; j += CONCURRENCY) {
        const chunk = batch.slice(j, j + CONCURRENCY);
        const results = await Promise.all(
          chunk.map(async ([key, candidates]) => ({ key, ok: await fetchAndStoreAsset(key, candidates, assets, fetcher) })),
        );
        for (const result of results) {
          if (result.ok) {
            batchSynced += 1;
            if (batchExamples.length < 4) batchExamples.push(result.key);
          } else {
            batchFailed += 1;
          }
        }
      }
      return { batchSynced, batchFailed, batchExamples };
    });
    synced += outcome.batchSynced;
    failed += outcome.batchFailed;
    for (const example of outcome.batchExamples) {
      if (examples.length < 4) examples.push(example);
    }
  }

  const change: SyncChange | null = synced > 0
    ? { category: "Assets", action: "added", count: synced, examples }
    : null;
  return { synced, skipped: plan.skipped, failed, change };
}

export async function syncAssetsFromDb(
  db: MasterDB,
  assets: AssetStore,
  fetcher: FetchLike,
  step: Checkpoint = inline,
): Promise<AssetSyncResult> {
  const required = await collectAssetsFromDb(db);
  return syncAssetSet(required, assets, fetcher, step);
}

export async function syncAssetsForStage(
  db: MasterDB,
  rows: readonly StageRow[],
  assets: AssetStore,
  fetcher: FetchLike,
  step: Checkpoint = inline,
): Promise<AssetSyncResult> {
  const required = collectAssetsFromStageRows(rows);
  // Also include any active DB materials/characters not replaced in this run so backfill is complete.
  const existingDbAssets = await collectAssetsFromDb(db);
  for (const [key, candidates] of existingDbAssets) {
    if (!required.has(key)) required.set(key, candidates);
  }
  return syncAssetSet(required, assets, fetcher, step);
}
