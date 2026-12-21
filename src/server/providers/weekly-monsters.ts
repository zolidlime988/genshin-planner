import { z } from "zod";
import type { FetchLike, LunarisMaterialListItem } from "./lunaris";
import type { ProviderMaterialRecord } from "./progression-records";

const bossType = "CODEX_SUBTYPE_BOSS";
const icon = z.string().regex(/^UI_MonsterIcon_[A-Za-z0-9_]{1,100}$/);
const bossRow = z.object({ subType: z.literal(bossType), enName: z.string().trim().min(1), icon });
const bossDetail = z.object({
  subType: z.literal(bossType), icon,
  rewards: z.array(z.union([z.number().int().positive(), z.string().regex(/^\d+$/)])).transform((ids) => ids.map(String)),
});

type Monster = { id: string; name: string; icon: string };
type Challenge = Monster & { rewards: readonly string[] };

export async function fetchWeeklyMonsters(fetcher: FetchLike, versionRoot: string): Promise<Monster[]> {
  const response = await fetcher(`${versionRoot}/monsterlist.json`);
  if (!response.ok) throw new Error(`Lunaris monster list request failed with ${response.status}`);
  const list = z.record(z.string(), z.unknown()).parse(await response.json());
  const bosses: Monster[] = [];
  for (const [id, value] of Object.entries(list)) {
    if (!/^\d+$/.test(id) || typeof value !== "object" || !value || !("subType" in value) || value.subType !== bossType) continue;
    const row = bossRow.parse(value);
    bosses.push({ id, name: row.enName, icon: row.icon });
  }
  if (!bosses.length) throw new Error("Lunaris monster list contains no weekly bosses");
  return bosses;
}

export async function fetchWeeklyRewards(fetcher: FetchLike, versionRoot: string, boss: Monster): Promise<Challenge> {
  const response = await fetcher(`${versionRoot}/en/monster/${boss.id}.json`);
  if (!response.ok) throw new Error(`Lunaris monster detail request failed with ${response.status}`);
  const detail = bossDetail.parse(await response.json());
  if (detail.icon !== boss.icon) throw new Error("Lunaris monster detail does not match the published catalog");
  return { ...boss, rewards: detail.rewards };
}

// Multiple records can represent phases of one encounter (e.g. the Narwhal).
// Use a deterministic ID even if the order or distribution of rewards changes.
function groupEncounters(bosses: readonly Challenge[]) {
  const groups = new Map<string, { monster: Monster; rewards: Set<string> }>();
  for (const { id, name, icon, rewards } of [...bosses].sort((a, b) => Number(a.id) - Number(b.id))) {
    const key = `${icon}:${name}`;
    const group = groups.get(key) ?? { monster: { id, name, icon }, rewards: new Set<string>() };
    for (const reward of rewards) group.rewards.add(reward);
    groups.set(key, group);
  }
  return [...groups.values()];
}

// Challenge rewards include gems, Mora and Dream Solvent. Only use verified talent
// drops or materials explicitly labelled as weekly challenge rewards in the live feed.
export function weeklyMaterials(bosses: readonly Challenge[], catalog: ReadonlyMap<string, LunarisMaterialListItem>,
  talentDrops: ReadonlySet<string>): ProviderMaterialRecord[] {
  const encounters = groupEncounters(bosses);
  const result: ProviderMaterialRecord[] = [];
  for (const [id, material] of catalog) {
    if (!material.weeklyChallenge && !talentDrops.has(id)) continue;
    const drop = { id, kind: "weekly-drop", name: material.name, imageUrl: material.assetUrl };
    const direct = encounters.filter(({ rewards }) => rewards.has(id));
    // The Game Before the Gate has an empty reward list. Its materials identify
    // the challenge by name. Never infer a match from a substring or adjacent IDs.
    const matches = direct.length ? direct : encounters.filter(({ monster }) => monster.name === material.weeklyChallenge);
    const monster = matches.length === 1 ? matches[0]?.monster : undefined;
    result.push(monster ? { ...drop, source: {
      kind: "weeklyBoss", sourceId: `monster:${monster.id}`, weeklyMaterialId: id, adventureRank: 55, monster,
    } } : drop);
  }
  return result;
}
