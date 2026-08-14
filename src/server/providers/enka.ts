import { z } from "zod";

const enkaCharacterSchema = z.object({
  characterId: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)]),
  level: z.number().int().min(1).max(90),
  ascension: z.number().int().min(0).max(6),
  talents: z.tuple([z.number().int().min(1).max(13), z.number().int().min(1).max(13), z.number().int().min(1).max(13)]),
  constellationBonuses: z.tuple([z.number().int().min(0).max(3), z.number().int().min(0).max(3), z.number().int().min(0).max(3)]).default([0, 0, 0]),
});

const enkaPreviewSchema = z.object({ uid: z.string().regex(/^\d+$/), characters: z.array(enkaCharacterSchema) });
const officialEnkaSchema = z.object({
  ttl: z.number().int().nonnegative(),
  playerInfo: z.object({ uid: z.union([z.string(), z.number()]).optional() }).passthrough(),
  avatarInfoList: z.array(z.object({
    avatarId: z.number().int().nonnegative(), propMap: z.record(z.string(), z.object({ ival: z.string() })),
    skillLevelMap: z.record(z.string(), z.number()).default({}),
    proudSkillExtraLevelMap: z.record(z.string(), z.number()).default({}),
    equipList: z.array(z.object({ itemId: z.number().int(), weapon: z.object({ level: z.number(), promoteLevel: z.number(), affixMap: z.record(z.string(), z.number()) }).optional(), flat: z.object({ icon: z.string().optional(), rankLevel: z.number().optional() }).optional() })).default([]),
  })).optional(),
});

export type EnkaPreview = Readonly<{
  uid: string;
  characters: ReadonlyArray<Readonly<{ characterId: string; level: number; ascension: number; talents: readonly [number, number, number] }>>;
}>;

export function normalizeEnkaPreview(input: unknown): EnkaPreview {
  const preview = enkaPreviewSchema.parse(input);
  return {
    uid: preview.uid,
    characters: preview.characters.map((character) => ({
      characterId: String(character.characterId),
      level: character.level,
      ascension: character.ascension,
      talents: character.talents.map((level, index) => Math.max(1, level - character.constellationBonuses[index]!)) as [number, number, number],
    })),
  };
}

/** Converts Enka's documented `/api/uid/{uid}/` response. A closed showcase has no avatarInfoList. */
/**
 * Maps Enka's opaque skill ids into the canonical Normal / Skill / Burst order.
 * Returning null is deliberate: an unmapped avatar must be reviewed, never
 * guessed from numeric skill ids.
 */
export type EnkaTalentOrderResolver = (avatarId: number, skillLevels: Readonly<Record<string, number>>, bonuses: Readonly<Record<string, number>>) => readonly [number, number, number] | null;

export type EnkaWeaponPreview = Readonly<{ itemId: string; equippedCharacterId: string; level: number; ascension: number; refinement: number; iconUrl?: string }>;
export type OfficialEnkaPreview = Readonly<{
  preview: EnkaPreview;
  ttlSeconds: number;
  showcaseOpen: boolean;
  weapons: readonly EnkaWeaponPreview[];
  reviewBlockedCharacterIds: readonly string[];
}>;

export function normalizeOfficialEnkaPreview(input: unknown, uid: string, talentOrder: EnkaTalentOrderResolver): OfficialEnkaPreview {
  const response = officialEnkaSchema.parse(input);
  const avatars = response.avatarInfoList ?? [];
  const normalized = avatars.map((avatar) => ({ avatar, talents: talentOrder(avatar.avatarId, avatar.skillLevelMap, avatar.proudSkillExtraLevelMap) }));
  return {
    ttlSeconds: response.ttl,
    showcaseOpen: response.avatarInfoList !== undefined,
    weapons: avatars.flatMap((avatar) => avatar.equipList.flatMap((item) => item.weapon === undefined ? [] : [{ itemId: String(item.itemId), equippedCharacterId: String(avatar.avatarId), level: item.weapon.level, ascension: item.weapon.promoteLevel, refinement: Math.max(...Object.values(item.weapon.affixMap), 0) + 1, ...(item.flat?.icon === undefined ? {} : { iconUrl: item.flat.icon }) }])),
    preview: {
      uid,
      characters: normalized.flatMap(({ avatar, talents }) => talents === null ? [] : [{ characterId: String(avatar.avatarId), level: Number(avatar.propMap["4001"]?.ival ?? 1), ascension: Number(avatar.propMap["1002"]?.ival ?? 0), talents }]),
    },
    reviewBlockedCharacterIds: normalized.flatMap(({ avatar, talents }) => talents === null ? [String(avatar.avatarId)] : []),
  };
}

type ExistingPlan = Readonly<{
  id: string;
  characterId: string;
  source: "manual" | "enka";
  priority: string;
  target: unknown;
  current?: unknown;
}>;

export function applyEnkaPreview<T extends ExistingPlan>(plans: readonly T[], preview: EnkaPreview, selectedPlanIds: readonly string[]): T[] {
  const selected = new Set(selectedPlanIds);
  return plans.map((plan) => {
    const incoming = preview.characters.find((character) => character.characterId === plan.characterId);
    if (incoming === undefined) return plan;
    if (plan.source === "manual" && !selected.has(plan.id)) throw new RangeError(`Manual plan ${plan.id} requires explicit selection before Enka apply`);
    return { ...plan, current: { level: incoming.level, ascension: incoming.ascension, talents: incoming.talents } };
  });
}

export async function fetchEnkaPreview(fetcher: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>, url: string, uid: string, talentOrder: EnkaTalentOrderResolver): Promise<OfficialEnkaPreview & Readonly<{ fetchedAt: string }>> {
  const response = await fetcher(`${url.replace(/\/$/, "")}/api/uid/${uid}/`, { headers: { "user-agent": "ResinRunway/1.0 (+local planner)" } });
  if (!response.ok) throw new Error(`Enka showcase request failed with ${response.status}`);
  const normalized = normalizeOfficialEnkaPreview(await response.json(), uid, talentOrder);
  return { ...normalized, fetchedAt: new Date().toISOString() };
}
