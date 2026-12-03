import { fetchGenshinDbCharacter, fetchGenshinDbMaterial } from "../providers/genshin-db";
import { buildMaterialGuide, readGuideParts } from "../providers/character-material-guide";
import { releasedDomainWeekdays } from "../providers/domain-schedule-master";
import { buildCharacterProgressionRecord, buildWeaponProgressionRecord, type ProviderMaterialRecord } from "../providers/progression-records";
import {
  extractLunarisCharacterCosts, extractLunarisWeaponCosts, fetchLunarisCatalogLists, fetchLunarisMaterialList,
  verifyLunarisProgressionTotals, verifyLunarisWeaponProgressionTotals,
  type FetchLike, type LunarisCatalogListItem, type LunarisManifest,
} from "../providers/lunaris";
import { CRYO_TRAVELER_CHARACTER_ID, CRYO_TRAVELER_TALENT_BOOK_FAMILY_IDS, parseTravelerProfileId } from "../../shared/traveler";

export const root = "https://api.lunaris.moe";
export const manifestUrl = root + "/data/version.json";
export type Checkpoint = <T>(name: string, work: () => Promise<T>) => Promise<T>;
export const inline: Checkpoint = (_, work) => work();
export const timedFetch: FetchLike = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
export type StageRow = { kind: "character" | "weapon" | "material" | "character-cost" | "weapon-cost"; id: string; name: string; data: Record<string, unknown> };
type Candidate = { entry: LunarisCatalogListItem; channel: "stable" | "prerelease"; kind: "character" | "weapon" };
export type Prepared = { rows: StageRow[]; stableVerification: string; prereleaseVerification: string };
function hash(value: unknown): string {
  const json = JSON.stringify(value);
  let sum = 2166136261;
  for (let i = 0; i < json.length; i++) sum = ((sum * 31) + json.charCodeAt(i)) >>> 0;
  return sum.toString(16);
}

// Bound network requests per durable step. Only normalized data crosses a checkpoint.
async function inGroups<T, R>(items: T[], label: string, step: Checkpoint, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += 16) {
    results.push(...await step(`${label} · ${i + 1}–${Math.min(i + 16, items.length)} of ${items.length}`, async () => {
      const group = items.slice(i, i + 16), values: R[] = [];
      for (let j = 0; j < group.length; j += 4) values.push(...await Promise.all(group.slice(j, j + 4).map(fn)));
      return values;
    }));
  }
  return results;
}

async function inspect(fetcher: FetchLike, candidate: Candidate, version: string) {
  const { entry, kind, channel } = candidate;
  const traveler = parseTravelerProfileId(entry.stableId);
  const url = `${root}/data/${version}/en/${kind === "character" ? "char" : "weapon"}/${entry.stableId}.json`;
  const response = await fetcher(url);
  if (!response.ok && response.status !== 404) throw new Error(`Lunaris detail request failed with ${response.status}`);
  const detail: unknown = response.ok ? await response.json() : null;
  let enrichment: unknown = null;
  if (detail && kind === "character") {
    if (traveler) enrichment = { provider: "lunaris", travelerElement: traveler.label };
    else if (channel === "stable") {
      try { enrichment = await fetchGenshinDbCharacter(fetcher, entry.name); }
      catch (error) {
        // Missing released-only enrichment is expected for newly published characters.
        if (!(error instanceof Error && (error.message.endsWith("with 404") || error.name === "ZodError" || error instanceof SyntaxError))) throw error;
      }
    }
  }
  const char = detail && enrichment && kind === "character" && channel === "stable" && (!traveler || entry.stableId === CRYO_TRAVELER_CHARACTER_ID)
    ? extractLunarisCharacterCosts(detail) : null;
  const weapon = detail && kind === "weapon" && channel === "stable" && entry.rarity ? extractLunarisWeaponCosts(detail, entry.rarity) : null;
  return { ...candidate, guideParts: kind === "character" ? readGuideParts(detail, entry.stableId) : null, detailHash: detail ? hash(detail) : null, enrichmentHash: enrichment ? hash(enrichment) : null,
    characterCosts: char && verifyLunarisProgressionTotals(char, { ignoreMora: true, characterId: entry.stableId }) ? char : null,
    weaponCosts: weapon && entry.rarity && verifyLunarisWeaponProgressionTotals(weapon, entry.rarity) ? weapon : null };
}

export async function prepareSnapshot(manifest: LunarisManifest, fetcher: FetchLike, step: Checkpoint = inline): Promise<Prepared> {
  const { liveVersion, prereleaseVersion } = manifest;
  if (![liveVersion, prereleaseVersion].every((v) => /^\d+\.\d+(?:\.\d+)?$/.test(v))) throw new Error("Invalid Lunaris version");
  const candidates = await step("Reading released and prerelease catalogs", async () => {
    const stable = await fetchLunarisCatalogLists(fetcher, root, liveVersion);
    const preview = liveVersion === prereleaseVersion ? stable : await fetchLunarisCatalogLists(fetcher, root, prereleaseVersion);
    if (![stable, preview].every((row) => row.characters.length && row.weapons.length)) throw new Error("A Lunaris catalog is empty");
    const entries: Candidate[] = [];
    for (const [key, kind] of [["characters","character"],["weapons","weapon"]] as const) {
      const ids = new Set(stable[key].map((e) => e.stableId));
      entries.push(...stable[key].map((entry) => ({ entry, kind, channel: "stable" as const })),
        ...preview[key].filter((e) => !ids.has(e.stableId)).map((entry) => ({ entry, kind, channel: "prerelease" as const })));
    }
    return entries;
  });
  const details = await inGroups(candidates, "Checking character and weapon details", step,
    (c) => inspect(fetcher, c, c.channel === "stable" ? liveVersion : prereleaseVersion));
  const materialIds = new Set<string>(["202","104319",...CRYO_TRAVELER_TALENT_BOOK_FAMILY_IDS]);
  const previewIds = new Set<string>();
  for (const {channel,guideParts} of details) {
    if (!guideParts) continue;
    for (const item of [...guideParts.ascension,...guideParts.talents,...guideParts.common]) {
      (channel === "stable" ? materialIds : previewIds).add(item.id);
    }
  }
  const scheduled = new Set<string>();
  for (const { entry, characterCosts, weaponCosts } of details) {
    for (const group of Object.values(characterCosts ?? weaponCosts ?? {})) {
      if (group && typeof group === "object") Object.keys(group).forEach((id) => materialIds.add(id));
    }
    if (entry.stableId === CRYO_TRAVELER_CHARACTER_ID && characterCosts) CRYO_TRAVELER_TALENT_BOOK_FAMILY_IDS.forEach((id) => scheduled.add(id));
    else {
      const first = Object.keys(characterCosts?.books ?? weaponCosts?.domain ?? {}).sort((a,b) => Number(a)-Number(b))[0];
      if (first) scheduled.add(first);
    }
  }
  const materials = new Map((await step("Reading progression materials", async () =>
    (await fetchLunarisMaterialList(fetcher, root, liveVersion)).filter((m) => materialIds.has(m.stableId)))).map((m) => [m.stableId, m]));
  // Beta-only materials can be absent from the live dictionary. Keep these names and icons out of Planner costs.
  const previewMaterials = previewIds.size ? new Map((await step("Reading prerelease guide materials", async () =>
    (await fetchLunarisMaterialList(fetcher, root, prereleaseVersion)).filter((m) => previewIds.has(m.stableId)))).map((m) => [m.stableId,m])) : materials;
  const schedules = await inGroups([...scheduled], "Checking domain schedules", step, async (id) => {
    const material = materials.get(id);
    if (material) {
      try {
        const { weekdays } = await fetchGenshinDbMaterial(fetcher, material.name);
        if (weekdays.length) return { id, weekdays };
      } catch (error) {
        // A known released calendar can cover temporary enrichment outages.
        if (!releasedDomainWeekdays(liveVersion, id) && !(error instanceof Error && (error.message.endsWith("with 404") || error.name === "ZodError" || error instanceof SyntaxError))) throw error;
      }
    }
    return { id, weekdays: releasedDomainWeekdays(liveVersion, id) ?? [] };
  });
  const days = new Map(schedules.map((r) => [r.id, r.weekdays]));
  const rows: StageRow[] = [];
  const used = new Map<string, ProviderMaterialRecord>();
  let characters = 0, weapons = 0, previewDetails = 0;
  for (const { entry, kind, channel, detailHash, enrichmentHash, characterCosts, weaponCosts, guideParts } of details) {
    const { stableId: id, name, version, assetUrl } = entry;
    const traveler = kind === "character" ? parseTravelerProfileId(id) : null;
    const record = characterCosts ? buildCharacterProgressionRecord(characterCosts, materials, days, { characterId: id }) :
      weaponCosts ? buildWeaponProgressionRecord(weaponCosts, materials, days) : null;
    const metadata = { detailHash, placeholder: !record, channel, ...(kind === "character"
      ? { enrichmentHash, changeDetection: "stable-id+detail-hash", ...(traveler ? { travelerElement: traveler.label, travelerAvatarId: traveler.avatarId } : {}) }
      : { changeDetection: "stable-numeric-id+detail-hash", rarityVerified: entry.rarity !== null }) };
    const releaseState = channel === "stable" ? "released" : "prerelease";
    const guide = guideParts ? buildMaterialGuide({characterId:id, name, state:releaseState, portraitUrl:assetUrl,
      version:channel === "stable" ? liveVersion : prereleaseVersion}, guideParts, channel === "stable" ? materials : previewMaterials, !!record) : null;
    rows.push({ kind, id, name, data: { channel, version, assetUrl, releaseState, ...(guide ? {guide} : {}), rarity: entry.rarity ?? 0, weaponType: entry.weaponType ?? "unknown", metadata } });
    if (channel === "prerelease" && detailHash) previewDetails++;
    if (!record) continue;
    if (kind === "character") characters++; else weapons++;
    rows.push({ kind: kind === "character" ? "character-cost" : "weapon-cost", id, name, data: { version,
      requirements: { mappings: record.mappings, providerAggregate: characterCosts ?? weaponCosts, verification: kind === "character"
        ? "released-material-groups-match; provider-mora-recorded-not-used" : "released-weapon-material-groups-match" } } });
    for (const m of record.materials) {
      const prior = used.get(m.id);
      used.set(m.id, prior ? { ...prior, imageUrl: prior.imageUrl ?? m.imageUrl, ...(prior.source === undefined && m.source ? { source: m.source } : {}) } : m);
    }
  }
  if (!characters) throw new Error("No released character requirements passed verification");
  for (const m of used.values()) rows.push({ kind: "material", id: m.id, name: m.name, data: { kind: m.kind,
    metadata: { imageUrl: m.imageUrl, ...(m.source ? { source: m.source } : {}), verification: "provider-id+canonical-source" } } });
  const total = (kind: Candidate["kind"]) => candidates.filter((c) => c.kind === kind && c.channel === "stable").length;
  return { rows, stableVerification: `lists+requirements:characters ${characters}/${total("character")}; weapons ${weapons}/${total("weapon")}`,
    prereleaseVerification: `prerelease-lists+details:${previewDetails}/${candidates.filter((c) => c.channel === "prerelease").length}; requirements-unverified` };
}
