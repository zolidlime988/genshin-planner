import { z } from "zod";
import { CHARACTER_ASCENSION_V1, TALENT_REQUIREMENTS_V1, calculateCharacterRequirements, calculateTalentRequirements } from "../../domain/progression";
import { verifyPrereleaseAggregate } from "../../domain/prerelease";
import { WEAPON_REQUIREMENTS_V1 } from "../../domain/weapon-master";
import type { WeaponRarity } from "../../shared/progression";
import { CRYO_TRAVELER_CHARACTER_ID, isTravelerProfileId, travelerCatalogName } from "../../shared/traveler";

const lunarisEntrySchema = z.object({
  id: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)]),
  name: z.string().min(1),
  version: z.string().min(1),
  prerelease: z.boolean().default(false),
});
const manifestSchema = z.object({
  timestamp: z.union([z.string(), z.number()]),
  version: z.string().min(1),
  versions: z.array(z.string().min(1)),
});
const catalogListSchema = z.record(z.string(), z.object({
  name: z.string().optional(), enName: z.string().optional(), id: z.union([z.string(), z.number()]).optional(), element: z.string().optional(),
  version: z.string().optional(), icon: z.string().optional(), CardImg: z.string().optional(), GachaImg: z.string().optional(), weaponIcon: z.string().optional(), qualityType: z.string().optional(), rarity: z.number().int().optional(), weaponType: z.string().optional(),
}).passthrough());
const materialListSchema = z.record(z.string(), z.object({
  enName: z.string().optional(), name: z.string().optional(), icon: z.string().optional(),
  enSources: z.array(z.string()).optional(),
  type: z.string().optional(), qualityType: z.string().optional(),
}).passthrough());
const weaponDetailSchema = z.object({
  ascension: z.array(z.object({ count: z.number().finite().nonnegative(), icon: z.string() })),
}).passthrough();

export type LunarisCatalogListItem = Readonly<{ stableId: string; name: string; version: string; assetUrl: string | null; rarity: 3 | 4 | 5 | null; weaponType: string | null }>;
export type LunarisCatalogLists = Readonly<{ characters: readonly LunarisCatalogListItem[]; weapons: readonly LunarisCatalogListItem[] }>;
export type LunarisMaterialListItem = Readonly<{
  stableId: string;
  name: string;
  icon: string | null;
  assetUrl: string | null;
  type: string | null;
  qualityType: string | null;
  weeklyChallenge?: string;
}>;

export type LunarisCatalogEntry = Readonly<{
  stableId: string;
  name: string;
  version: string;
  releaseState: "released" | "prerelease";
}>;

const releasedVersion = (version: string): string => {
  const match = /^(\d+)\.(\d+)/.exec(version);
  if (match === null) throw new RangeError(`Lunaris released version is not major.minor compatible: ${version}`);
  return `${match[1]}.${match[2]}.0`;
};

export function normalizeLunarisManifest(input: unknown): LunarisCatalogEntry[] {
  return z.array(lunarisEntrySchema).parse(input).map((entry) => ({
    stableId: String(entry.id),
    name: entry.name,
    version: entry.prerelease ? entry.version : releasedVersion(entry.version),
    releaseState: entry.prerelease ? "prerelease" : "released",
  }));
}

/** Normalizes Lunaris `charlist.json`/`weaponlist.json` maps by numeric key. */
export function normalizeLunarisCatalogList(input: unknown, version: string, kind: "character" | "weapon" = "character"): LunarisCatalogListItem[] {
  return Object.entries(catalogListSchema.parse(input)).flatMap(([key, value]) => {
    const stableId = String(value.id ?? key);
    if (!/^\d+$/.test(stableId) && (kind !== "character" || !isTravelerProfileId(stableId))) return [];
    const icon = kind === "weapon" ? value.weaponIcon ?? value.icon : value.CardImg ?? value.GachaImg ?? value.icon;
    const normalizedIcon = icon?.replace(/\.webp$/i, "");
    const assetIcon = kind === "character" ? normalizedIcon?.replace(/^UI_Gacha_AvatarIcon_/, "UI_AvatarIcon_") : normalizedIcon;
    const qualityRarity = value.qualityType === "QUALITY_ORANGE" ? 5 : value.qualityType === "QUALITY_PURPLE" ? 4 : value.qualityType === "QUALITY_BLUE" || value.qualityType === "QUALITY_GREEN" ? 3 : null;
    const rarity = value.rarity === 3 || value.rarity === 4 || value.rarity === 5 ? value.rarity : qualityRarity;
    const providerName = value.name ?? value.enName ?? stableId;
    return [{ stableId, name: kind === "character" ? travelerCatalogName(stableId, providerName) : providerName, version: value.version ?? version, assetUrl: assetIcon === undefined ? null : `https://api.lunaris.moe/data/assets/${kind === "weapon" ? "weaponicon" : "avataricon"}/${assetIcon}.webp`, rarity, weaponType: kind === "weapon" ? value.weaponType ?? null : null }];
  });
}

export async function fetchLunarisCatalogLists(fetcher: FetchLike, baseUrl: string, version: string): Promise<LunarisCatalogLists> {
  const root = `${baseUrl.replace(/\/$/, "")}/data/${version}`;
  const [characters, weapons] = await Promise.all([fetcher(`${root}/charlist.json`), fetcher(`${root}/weaponlist.json`)]);
  if (!characters.ok || !weapons.ok) {
    const missing = [characters.status === 404 && "characters", weapons.status === 404 && "weapons"].filter(Boolean);
    if (missing.length && [characters, weapons].every((r) => r.ok || r.status === 404)) {
      throw new Error(`Lunaris ${version} catalog unavailable for ${missing.join(" and ")} (404). The next sync will retry.`);
    }
    throw new Error(`Lunaris catalog list request failed for ${version} (characters ${characters.status}, weapons ${weapons.status})`);
  }
  return { characters: normalizeLunarisCatalogList(await characters.json(), version, "character"), weapons: normalizeLunarisCatalogList(await weapons.json(), version, "weapon") };
}

/** Normalizes the progression-relevant metadata in Lunaris `materiallist.json`. */
export function normalizeLunarisMaterialList(input: unknown): LunarisMaterialListItem[] {
  return Object.entries(materialListSchema.parse(input)).flatMap(([key, value]) => {
    if (!/^\d+$/.test(key)) return [];
    const icon = value.icon ?? null;
    const challenge = value.enSources?.map((s) => /^Lv\.?\s*70\+\s+(.+?)\s+Challenge Rewards?$/i.exec(s.trim())?.[1])
      .find(Boolean);
    return [{
      stableId: key,
      name: value.enName ?? value.name ?? key,
      icon,
      assetUrl: icon === null ? null : `https://enka.network/ui/${icon}.png`,
      type: value.type ?? null,
      qualityType: value.qualityType ?? null,
      ...(challenge && { weeklyChallenge: challenge }),
    }];
  });
}

export async function fetchLunarisMaterialList(fetcher: FetchLike, baseUrl: string, version: string): Promise<LunarisMaterialListItem[]> {
  const url = `${baseUrl.replace(/\/$/, "")}/data/${version}/materiallist.json`;
  const response = await fetcher(url, { headers: { "user-agent": "ResinRunway/1.0 (+provider sync)" } });
  if (!response.ok) throw new Error(`Lunaris material list request failed with ${response.status}`);
  return normalizeLunarisMaterialList(await response.json());
}

export type LunarisCharacterCosts = Readonly<{ mora: number; gem: Readonly<Record<string, number>>; boss: Readonly<Record<string, number>>; specialty: Readonly<Record<string, number>>; enemy: Readonly<Record<string, number>>; talentEnemy?: Readonly<Record<string, number>>; books: Readonly<Record<string, number>>; weekly: Readonly<Record<string, number>>; crown: number }>;
const numericRecord = (value: unknown): Record<string, number> => typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).flatMap(([id, count]) => typeof count === "number" ? [[id, count]] : [])) : {};
// Lunaris rounds the full-level XP material budget differently from the planner's raw XP table.
const lunarisLevel90MoraAdjustment = 130;

/** Extracts only progression-relevant ids/totals from a Lunaris character detail. */
export function extractLunarisCharacterCosts(detail: unknown): LunarisCharacterCosts | null {
  if (typeof detail !== "object" || detail === null) return null;
  const root = detail as { ascension?: Record<string, unknown>; skills?: { leveling?: Record<string, unknown> } };
  const ascension = root.ascension; const leveling = root.skills?.leveling;
  if (ascension === undefined || leveling === undefined) return null;
  const mora = typeof ascension["202"] === "number" ? ascension["202"] : typeof ascension.mora === "number" ? ascension.mora : null;
  if (mora === null) return null;
  return { mora, gem: numericRecord(ascension.elemental), boss: numericRecord(ascension.elitemonster), specialty: numericRecord(ascension.speciality), enemy: numericRecord(ascension.worldmonster), talentEnemy: numericRecord(leveling.worldmonster), books: numericRecord(leveling.books), weekly: numericRecord(leveling.weekly), crown: typeof leveling.crown === "number" ? leveling.crown : Object.values(numericRecord(leveling.crown)).reduce((total, value) => total + value, 0) };
}

/**
 * Fails closed when the provider's full-build aggregate diverges from the
 * Task 2 canonical templates. Exact material ids are supplied separately by
 * catalog mappings; this validates the progression quantities, including Mora.
 */
export function verifyLunarisProgressionTotals(costs: LunarisCharacterCosts, options: Readonly<{ ignoreMora?: boolean; characterId?: string }> = {}): boolean {
  const character = calculateCharacterRequirements({ level: 1, ascension: 0 }, { level: 90, ascension: 6 });
  const talents = calculateTalentRequirements([1, 1, 1], [10, 10, 10]);
  // Lunaris' released-detail aggregate uses the game's cumulative level-90
  // rounding convention: its full triple-crown total is 130 Mora below the
  // Task 2 XP-table ceiling result (7,049,900 vs 7,050,030). This is a
  // documented source-semantic adjustment, not an estimate or tolerance.
  const sum = (row: Readonly<Record<string, number>>): number => Object.values(row).reduce((total, value) => total + value, 0);
  const isCryoTraveler = options.characterId === CRYO_TRAVELER_CHARACTER_ID;
  const cryoBooks = { "104365": 9, "104366": 18, "104367": 18, "104369": 33, "104370": 36, "104372": 12, "104373": 60 };
  const exactRecord = (actual: Readonly<Record<string, number>>, expected: Readonly<Record<string, number>>): boolean => {
    const actualEntries = Object.entries(actual).filter(([, value]) => value !== 0).sort(([left], [right]) => left.localeCompare(right));
    const expectedEntries = Object.entries(expected).filter(([, value]) => value !== 0).sort(([left], [right]) => left.localeCompare(right));
    return actualEntries.length === expectedEntries.length && actualEntries.every(([id, value], index) => id === expectedEntries[index]?.[0] && value === expectedEntries[index]?.[1]);
  };
  return (options.ignoreMora || costs.mora === character.mora + talents.mora - lunarisLevel90MoraAdjustment)
    && sum(costs.gem) === character.gem.reduce((total, value) => total + value, 0)
    && sum(costs.boss) === (isCryoTraveler ? 0 : character.bossMaterial)
    && sum(costs.specialty) === character.localSpecialty
    && sum(costs.enemy) === character.enemyDrop.reduce((total, value) => total + value, 0)
    && (Object.keys(costs.talentEnemy ?? {}).length === 0 || sum(costs.talentEnemy ?? {}) === talents.enemyDrop.reduce((total, value) => total + value, 0))
    && (isCryoTraveler ? exactRecord(costs.books, cryoBooks) : sum(costs.books) === talents.talentBook.reduce((total, value) => total + value, 0))
    && sum(costs.weekly) === talents.weeklyMaterial
    && costs.crown === talents.crown;
}

/** Check each grade against the canonical progression, including Mora for previews. */
export function reconstructLunarisCharacterCosts(costs: LunarisCharacterCosts, options: { ignoreMora?: boolean } = {}) {
  const families = { gem: costs.gem, boss: costs.boss, specialty: costs.specialty, enemy: costs.enemy,
    talentEnemy: costs.talentEnemy ?? {}, books: costs.books, weekly: costs.weekly };
  const widths = { gem: 4, boss: 1, specialty: 1, enemy: 3, talentEnemy: 3, books: 3, weekly: 1 };
  type Family = keyof typeof families;
  const ids = (group: Readonly<Record<string, number>>) => Object.keys(group).sort((a, b) => Number(a) - Number(b));
  const entries = Object.entries(families) as Array<[Family, Readonly<Record<string, number>>]>;
  // The planner tracks one consecutive material family per vector. Never map mixed families by their first ID.
  if (entries.some(([family, group]) => {
    const keys = ids(group);
    return keys.length !== widths[family] || keys.some((id, index) => !/^\d+$/.test(id) || Number(id) !== Number(keys[0]) + index);
  })) return null;
  const counts = (family: Family, amounts: readonly number[], multiplier = 1) =>
    Object.fromEntries(ids(families[family]).map((id, index) => [`${family}:${id}`, amounts[index]! * multiplier]));
  const mora = (amount: number) => options.ignoreMora ? {} : { mora: amount };
  const aggregate = { ...mora(costs.mora), crown: costs.crown,
    ...Object.fromEntries(entries.flatMap(([family, group]) => Object.entries(group).map(([id, amount]) => [`${family}:${id}`, amount]))) };
  const xp = calculateCharacterRequirements({ level: 1, ascension: 0 }, { level: 90, ascension: 0 });
  const levels = [
    mora(xp.mora - lunarisLevel90MoraAdjustment),
    ...CHARACTER_ASCENSION_V1.map((step) => ({ ...mora(step.mora), ...counts("gem", step.gem),
      ...counts("boss", [step.bossMaterial]), ...counts("specialty", [step.localSpecialty]), ...counts("enemy", step.enemyDrop) })),
    ...TALENT_REQUIREMENTS_V1.map((step) => ({ ...mora(step.mora * 3), crown: step.crown * 3,
      ...counts("books", step.talentBook, 3), ...counts("talentEnemy", step.enemyDrop, 3), ...counts("weekly", [step.weeklyMaterial], 3) })),
  ];
  const proof = { aggregate, levels };
  return verifyPrereleaseAggregate(proof).status === "verified" ? proof : null;
}

export type LunarisWeaponCosts = Readonly<{
  mora: number;
  domain: Readonly<Record<string, number>>;
  elite: Readonly<Record<string, number>>;
  enemy: Readonly<Record<string, number>>;
}>;

const addWeaponVector = (target: number[], values: readonly number[]): void => {
  values.forEach((value, index) => { target[index] = (target[index] ?? 0) + value; });
};

const expectedWeaponAggregate = (rarity: WeaponRarity): Readonly<{ mora: number; domain: number[]; elite: number[]; enemy: number[] }> => {
  const aggregate = { mora: 0, domain: [0, 0, 0, 0], elite: [0, 0, 0], enemy: [0, 0, 0] };
  for (const row of WEAPON_REQUIREMENTS_V1[rarity].ascensions) {
    aggregate.mora += row.mora;
    addWeaponVector(aggregate.domain, row.domainMaterial);
    addWeaponVector(aggregate.elite, row.eliteMaterial);
    addWeaponVector(aggregate.enemy, row.enemyDrop);
  }
  return aggregate;
};

const recordValues = (record: Readonly<Record<string, number>>): number[] => Object.entries(record)
  .sort(([left], [right]) => Number(left) - Number(right))
  .map(([, value]) => value);
const sameVector = (left: readonly number[], right: readonly number[]): boolean => left.length === right.length && left.every((value, index) => value === right[index]);

/** Extracts a weapon's exact full-ascension material families, failing closed on aggregate drift. */
export function extractLunarisWeaponCosts(detail: unknown, rarity: WeaponRarity): LunarisWeaponCosts | null {
  const parsed = weaponDetailSchema.safeParse(detail);
  if (!parsed.success) return null;
  let mora: number | null = null;
  const items: Array<readonly [string, number]> = [];
  for (const entry of parsed.data.ascension) {
    const match = /^UI_ItemIcon_(\d+)$/.exec(entry.icon);
    if (match === null) continue;
    const id = match[1]!;
    if (id === "202") { mora = entry.count; continue; }
    items.push([id, entry.count]);
  }
  // Distinct drop families can have adjacent IDs, as they do for Torrents of Spring.
  const findFamily = (quantities: readonly number[]) => {
    for (let index = 0; index <= items.length - quantities.length; index++) {
      const family = items.slice(index, index + quantities.length);
      if (family.every(([id, count], grade) => Number(id) === Number(family[0]![0]) + grade && count === quantities[grade])) {
        return Object.fromEntries(family);
      }
    }
    return undefined;
  };
  const expected = expectedWeaponAggregate(rarity);
  const domain = findFamily(expected.domain);
  const elite = findFamily(expected.elite);
  const enemy = findFamily(expected.enemy);
  if (mora === null || domain === undefined || elite === undefined || enemy === undefined) return null;
  const costs = { mora, domain, elite, enemy };
  return verifyLunarisWeaponProgressionTotals(costs, rarity) ? costs : null;
}

export function verifyLunarisWeaponProgressionTotals(costs: LunarisWeaponCosts, rarity: WeaponRarity): boolean {
  const expected = expectedWeaponAggregate(rarity);
  return costs.mora === expected.mora
    && sameVector(recordValues(costs.domain), expected.domain)
    && sameVector(recordValues(costs.elite), expected.elite)
    && sameVector(recordValues(costs.enemy), expected.enemy);
}

export type LunarisManifest = Readonly<{ timestamp: string; liveVersion: string; prereleaseVersion: string; versions: readonly string[] }>;

/** Parses Lunaris version.json. Catalog lists are normalized separately by `normalizeLunarisManifest`. */
export function parseLunarisVersionManifest(input: unknown): LunarisManifest {
  const manifest = manifestSchema.parse(input);
  return { timestamp: String(manifest.timestamp), liveVersion: releasedVersion(manifest.version), prereleaseVersion: manifest.version, versions: manifest.versions };
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export async function fetchLunarisManifest(fetcher: FetchLike, url: string, previous?: Readonly<{ etag?: string; lastModified?: string }>): Promise<
  Readonly<{ status: "unchanged" }> | Readonly<{ status: "updated"; manifest: LunarisManifest; etag: string | null; lastModified: string | null }>
> {
  const headers = new Headers({ "user-agent": "ResinRunway/1.0 (+local planner)" });
  if (previous?.etag !== undefined) headers.set("if-none-match", previous.etag);
  if (previous?.lastModified !== undefined) headers.set("if-modified-since", previous.lastModified);
  const response = await fetcher(url, { headers });
  if (response.status === 304) return { status: "unchanged" };
  if (!response.ok) throw new Error(`Lunaris manifest request failed with ${response.status}`);
  return {
    status: "updated",
    manifest: parseLunarisVersionManifest(await response.json()),
    etag: response.headers.get("etag"),
    lastModified: response.headers.get("last-modified"),
  };
}
