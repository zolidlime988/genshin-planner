import { describe, expect, it } from "vitest";

import type { LunarisMaterialListItem } from "./lunaris";
import { buildCharacterProgressionRecord, buildWeaponProgressionRecord } from "./progression-records";

const material = (stableId: string, name = stableId): LunarisMaterialListItem => ({
  stableId,
  name,
  icon: `UI_ItemIcon_${stableId}`,
  assetUrl: `https://enka.network/ui/UI_ItemIcon_${stableId}.png`,
  type: "MATERIAL_AVATAR_MATERIAL",
  qualityType: "QUALITY_GREEN",
});

describe("provider progression records", () => {
  it("uses point-based virtual currencies and verified farming/checklist sources for a character", () => {
    const materials = new Map([
      material("104151", "Vayuda Turquoise Sliver"), material("113071", "Talisman of the Enigmatic Land"),
      material("101206", "Sea Ganoderma"), material("112044", "Old Handguard"),
      material("104320", "Teachings of Transience"), material("113060", "Fading Candle"),
    ].map((row) => [row.stableId, row]));
    const record = buildCharacterProgressionRecord({
      mora: 7_049_900, crown: 3,
      gem: { "104151": 1, "104152": 9, "104153": 9, "104154": 6 }, boss: { "113071": 46 },
      specialty: { "101206": 168 }, enemy: { "112044": 18, "112045": 30, "112046": 36 },
      books: { "104320": 9, "104321": 63, "104322": 114 }, weekly: { "113060": 18 },
    }, materials, new Map([["104320", [1, 4]]]));

    expect(record?.mappings).toMatchObject({ characterXp: "character-xp", mora: "mora", crown: "crown", talentBook: "104320" });
    expect(record?.materials.find((row) => row.id === "113071")?.source).toEqual({ kind: "eliteBoss", sourceId: "113071", bossMaterialId: "113071", gemMaterialId: "104151" });
    expect(record?.materials.find((row) => row.id === "104320")?.source).toEqual({ kind: "mastery", materialId: "104320", difficulty: 45, weekdays: [1, 4] });
    expect(record?.materials.find((row) => row.id === "101206")?.source).toEqual({ kind: "nonResin", materialId: "101206" });
  });

  it("creates canonical weapon mappings without pretending weapon EXP is an ore count", () => {
    const materials = new Map([
      material("114041", "Oasis Garden's Reminiscence"), material("112071", "Damaged Prism"), material("112059", "Fungal Spores"),
    ].map((row) => [row.stableId, row]));
    const record = buildWeaponProgressionRecord({
      mora: 225_000,
      domain: { "114041": 5, "114042": 14, "114043": 14, "114044": 6 },
      elite: { "112071": 23, "112072": 27, "112073": 41 },
      enemy: { "112059": 15, "112060": 23, "112061": 27 },
    }, materials, new Map([["114041", [1, 4]]]));

    expect(record?.mappings).toEqual({ weaponXp: "weapon-xp", mora: "mora", domainMaterial: "114041", eliteMaterial: "112071", enemyDrop: "112059" });
    expect(record?.materials.find((row) => row.id === "114041")?.source).toEqual({ kind: "forgery", materialId: "114041", difficulty: 40, weekdays: [1, 4] });
    expect(record?.materials.find((row) => row.id === "weapon-xp")?.name).toBe("Weapon EXP points");
  });

  it("maps Cryo Traveler without an invented elite-boss drop and reconstructs the rotating talent books", () => {
    const ids = [
      ["104101", "Brilliant Diamond Sliver", "QUALITY_GREEN"],
      ["100024", "Windwheel Aster", "QUALITY_GREEN"],
      ["112005", "Damaged Mask", "QUALITY_WHITE"],
      ["104365", "Teachings of Charity", "QUALITY_GREEN"],
      ["104366", "Guide to Charity", "QUALITY_BLUE"],
      ["104367", "Philosophies of Charity", "QUALITY_PURPLE"],
      ["104368", "Teachings of Fortitude", "QUALITY_GREEN"],
      ["104369", "Guide to Fortitude", "QUALITY_BLUE"],
      ["104370", "Philosophies of Fortitude", "QUALITY_PURPLE"],
      ["104371", "Teachings of Glory", "QUALITY_GREEN"],
      ["104372", "Guide to Glory", "QUALITY_BLUE"],
      ["104373", "Philosophies of Glory", "QUALITY_PURPLE"],
      ["113075", "Ascended Sample: Queen", "QUALITY_PURPLE"],
    ] as const;
    const materials = new Map(ids.map(([stableId, name, qualityType]) => [stableId, {
      stableId, name, qualityType, icon: `UI_ItemIcon_${stableId}`, assetUrl: null, type: "MATERIAL_AVATAR_MATERIAL",
    }]));
    const record = buildCharacterProgressionRecord({
      mora: 7_049_900,
      crown: 3,
      gem: { "104101": 1, "104102": 9, "104103": 9, "104104": 6 },
      boss: {},
      specialty: { "100024": 168 },
      enemy: { "112005": 18, "112006": 30, "112007": 36 },
      books: { "104365": 9, "104366": 18, "104367": 18, "104369": 33, "104370": 36, "104372": 12, "104373": 60 },
      weekly: { "113075": 18 },
    }, materials, new Map([
      ["104365", [1, 4]], ["104368", [2, 5]], ["104371", [3, 6]],
    ]), { characterId: "10000005_CRYO" });

    expect(record).toMatchObject({
      mappings: {
        gem: "104101",
        talentBookSchedule: [
          { targetLevel: 2, materialId: "104365", grade: 0 },
          { targetLevel: 3, materialId: "104368", grade: 1 },
          { targetLevel: 4, materialId: "104371", grade: 1 },
          { targetLevel: 5, materialId: "104365", grade: 1 },
          { targetLevel: 6, materialId: "104368", grade: 1 },
          { targetLevel: 7, materialId: "104371", grade: 2 },
          { targetLevel: 8, materialId: "104365", grade: 2 },
          { targetLevel: 9, materialId: "104368", grade: 2 },
          { targetLevel: 10, materialId: "104371", grade: 2 },
        ],
      },
    });
    expect(record?.mappings).not.toHaveProperty("bossMaterial");
    expect(record?.materials.find((row) => row.id === "104101")?.source).toEqual({ kind: "nonResin", materialId: "104101" });
    expect(record?.materials.filter((row) => row.kind === "talent-book").map((row) => row.id)).toEqual(["104365", "104368", "104371"]);
  });
});
