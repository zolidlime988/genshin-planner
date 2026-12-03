import type { MaterialSource } from "../estimation/schemas";
import type { LunarisCharacterCosts, LunarisMaterialListItem, LunarisWeaponCosts } from "./lunaris";
import { CRYO_TRAVELER_CHARACTER_ID, CRYO_TRAVELER_TALENT_BOOK_FAMILY_IDS, CRYO_TRAVELER_TALENT_BOOK_SCHEDULE_V1 } from "../../shared/traveler";

export type ProviderMaterialRecord = Readonly<{
  id: string;
  name: string;
  kind: string;
  imageUrl: string | null;
  source?: MaterialSource;
}>;

export type CharacterProgressionRecord = Readonly<{
  mappings: Readonly<{
    characterXp: string; mora: string; gem: string; bossMaterial?: string; localSpecialty: string;
    enemyDrop: string; talentBook: string; talentEnemyDrop: string; weeklyMaterial: string; crown: string;
    talentBookSchedule?: readonly Readonly<{ targetLevel: number; materialId: string; grade: 0 | 1 | 2 }>[];
  }>;
  materials: readonly ProviderMaterialRecord[];
}>;

export type WeaponProgressionRecord = Readonly<{
  mappings: Readonly<{ weaponXp: string; mora: string; domainMaterial: string; eliteMaterial: string; enemyDrop: string }>;
  materials: readonly ProviderMaterialRecord[];
}>;

const firstId = (group: Readonly<Record<string, number>>): string | null => Object.keys(group).sort((left, right) => Number(left) - Number(right))[0] ?? null;

const providerMaterial = (
  catalog: ReadonlyMap<string, LunarisMaterialListItem>, id: string, kind: string, source?: MaterialSource,
): ProviderMaterialRecord | null => {
  const row = catalog.get(id);
  if (row === undefined) return null;
  return { id, name: row.name, kind, imageUrl: row.assetUrl, ...(source === undefined ? {} : { source }) };
};

const virtualMaterial = (id: string, name: string, kind: string, source: MaterialSource, imageUrl: string | null = null): ProviderMaterialRecord => ({ id, name, kind, imageUrl, source });
const domainWeekdays = (weekdays: readonly number[] | undefined): number[] | null => {
  if (weekdays === undefined) return null;
  const scheduled = [...new Set(weekdays.filter((day) => day > 0 && day < 7))].sort((left, right) => left - right);
  return scheduled.length === 0 ? null : scheduled;
};

export function buildCharacterProgressionRecord(
  costs: LunarisCharacterCosts,
  catalog: ReadonlyMap<string, LunarisMaterialListItem>,
  weekdaysByMaterialId: ReadonlyMap<string, readonly number[]>,
  options: Readonly<{ characterId?: string }> = {},
): CharacterProgressionRecord | null {
  const gem = firstId(costs.gem); const bossMaterial = firstId(costs.boss); const localSpecialty = firstId(costs.specialty);
  const enemyDrop = firstId(costs.enemy); const talentEnemyDrop = firstId(costs.talentEnemy ?? {}) ?? enemyDrop; const talentBook = firstId(costs.books); const weeklyMaterial = firstId(costs.weekly);
  const isCryoTraveler = options.characterId === CRYO_TRAVELER_CHARACTER_ID;
  if (gem === null || localSpecialty === null || enemyDrop === null || talentEnemyDrop === null || talentBook === null || weeklyMaterial === null || (!isCryoTraveler && bossMaterial === null)) return null;
  if (isCryoTraveler) {
    if (bossMaterial !== null) return null;
    const talentBookRows = CRYO_TRAVELER_TALENT_BOOK_FAMILY_IDS.map((materialId) => {
      const weekdays = domainWeekdays(weekdaysByMaterialId.get(materialId));
      return providerMaterial(catalog, materialId, "talent-book", weekdays === null ? undefined : { kind: "mastery", materialId, difficulty: 45, weekdays });
    });
    const materialRows = [
      providerMaterial(catalog, gem, "gem", { kind: "nonResin", materialId: gem }),
      providerMaterial(catalog, localSpecialty, "local-specialty", { kind: "nonResin", materialId: localSpecialty }),
      providerMaterial(catalog, enemyDrop, "enemy-drop", { kind: "nonResin", materialId: enemyDrop }),
      providerMaterial(catalog, talentEnemyDrop, "enemy-drop", { kind: "nonResin", materialId: talentEnemyDrop }),
      ...talentBookRows,
      providerMaterial(catalog, weeklyMaterial, "weekly-drop", { kind: "weeklyBoss", sourceId: weeklyMaterial, weeklyMaterialId: weeklyMaterial, adventureRank: 55 }),
    ];
    if (materialRows.some((row) => row === null)) return null;
    const mora = catalog.get("202"); const crown = catalog.get("104319");
    return {
      mappings: {
        characterXp: "character-xp", mora: "mora", gem, localSpecialty, enemyDrop, talentBook,
        talentEnemyDrop, weeklyMaterial, crown: "crown", talentBookSchedule: CRYO_TRAVELER_TALENT_BOOK_SCHEDULE_V1,
      },
      materials: [
        virtualMaterial("character-xp", "Character EXP points", "experience", { kind: "experienceLey", materialId: "character-xp" }),
        virtualMaterial("mora", "Mora", "currency", { kind: "moraLey", materialId: "mora" }, mora?.assetUrl ?? null),
        virtualMaterial("crown", "Crown of Insight", "crown", { kind: "nonResin", materialId: "crown" }, crown?.assetUrl ?? null),
        ...(materialRows as ProviderMaterialRecord[]),
      ],
    };
  }
  const weekdays = domainWeekdays(weekdaysByMaterialId.get(talentBook));
  const materialRows = [
    providerMaterial(catalog, gem, "gem"),
    providerMaterial(catalog, bossMaterial!, "boss-drop", { kind: "eliteBoss", sourceId: bossMaterial!, bossMaterialId: bossMaterial!, gemMaterialId: gem }),
    providerMaterial(catalog, localSpecialty, "local-specialty", { kind: "nonResin", materialId: localSpecialty }),
    providerMaterial(catalog, enemyDrop, "enemy-drop", { kind: "nonResin", materialId: enemyDrop }),
    ...(talentEnemyDrop === enemyDrop ? [] : [providerMaterial(catalog, talentEnemyDrop, "enemy-drop", { kind: "nonResin", materialId: talentEnemyDrop })]),
    providerMaterial(catalog, talentBook, "talent-book", weekdays === null ? undefined : { kind: "mastery", materialId: talentBook, difficulty: 45, weekdays }),
    providerMaterial(catalog, weeklyMaterial, "weekly-drop", { kind: "weeklyBoss", sourceId: weeklyMaterial, weeklyMaterialId: weeklyMaterial, adventureRank: 55 }),
  ];
  if (materialRows.some((row) => row === null)) return null;
  const mora = catalog.get("202"); const crown = catalog.get("104319");
  return {
    mappings: { characterXp: "character-xp", mora: "mora", gem, bossMaterial: bossMaterial!, localSpecialty, enemyDrop, talentBook, talentEnemyDrop, weeklyMaterial, crown: "crown" },
    materials: [
      virtualMaterial("character-xp", "Character EXP points", "experience", { kind: "experienceLey", materialId: "character-xp" }),
      virtualMaterial("mora", "Mora", "currency", { kind: "moraLey", materialId: "mora" }, mora?.assetUrl ?? null),
      virtualMaterial("crown", "Crown of Insight", "crown", { kind: "nonResin", materialId: "crown" }, crown?.assetUrl ?? null),
      ...(materialRows as ProviderMaterialRecord[]),
    ],
  };
}

export function buildWeaponProgressionRecord(
  costs: LunarisWeaponCosts,
  catalog: ReadonlyMap<string, LunarisMaterialListItem>,
  weekdaysByMaterialId: ReadonlyMap<string, readonly number[]>,
): WeaponProgressionRecord | null {
  const domainMaterial = firstId(costs.domain); const eliteMaterial = firstId(costs.elite); const enemyDrop = firstId(costs.enemy);
  if (domainMaterial === null || eliteMaterial === null || enemyDrop === null) return null;
  const weekdays = domainWeekdays(weekdaysByMaterialId.get(domainMaterial));
  const materialRows = [
    providerMaterial(catalog, domainMaterial, "weapon-domain", weekdays === null ? undefined : { kind: "forgery", materialId: domainMaterial, difficulty: 40, weekdays }),
    providerMaterial(catalog, eliteMaterial, "enemy-drop", { kind: "nonResin", materialId: eliteMaterial }),
    providerMaterial(catalog, enemyDrop, "enemy-drop", { kind: "nonResin", materialId: enemyDrop }),
  ];
  if (materialRows.some((row) => row === null)) return null;
  const mora = catalog.get("202");
  return {
    mappings: { weaponXp: "weapon-xp", mora: "mora", domainMaterial, eliteMaterial, enemyDrop },
    materials: [
      virtualMaterial("weapon-xp", "Weapon EXP points", "weapon-xp", { kind: "nonResin", materialId: "weapon-xp" }),
      virtualMaterial("mora", "Mora", "currency", { kind: "moraLey", materialId: "mora" }, mora?.assetUrl ?? null),
      ...(materialRows as ProviderMaterialRecord[]),
    ],
  };
}
