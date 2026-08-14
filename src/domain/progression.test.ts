import { describe, expect, test } from "vitest";

import {
  CHARACTER_ASCENSION_V1,
  TALENT_REQUIREMENTS_V1,
  WEAPON_REQUIREMENTS_V1,
  calculateCharacterRequirements,
  calculateTalentRequirements,
  calculateWeaponRequirements,
} from "./progression";
import { characterPlanSchema, weaponPlanSchema } from "../shared/progression";

describe("progression validation", () => {
  test("rejects targets behind current character progress", () => {
    expect(() =>
      characterPlanSchema.parse({
        current: { level: 80, ascension: 5, talents: [8, 8, 8] },
        target: { level: 70, ascension: 4, talents: [8, 8, 8] },
      }),
    ).toThrow();
  });

  test("models an optional owned weapon and a planned replacement as separate deltas", () => {
    const parsed = weaponPlanSchema.parse({
      owned: { rarity: 4, currentLevel: 80, currentAscension: 5, targetLevel: 90, targetAscension: 6 },
      planned: { rarity: 5, currentLevel: 1, currentAscension: 0, targetLevel: 90, targetAscension: 6 },
    });
    expect(parsed.owned?.rarity).toBe(4);
    expect(parsed.planned?.rarity).toBe(5);
  });
});

describe("canonical progression requirements", () => {
  test("calculates the released character 1/0 to 90/6 progression totals", () => {
    expect(calculateCharacterRequirements({ level: 1, ascension: 0 }, { level: 90, ascension: 6 })).toEqual({
      characterXp: 8_362_650,
      mora: 2_092_530,
      gem: [1, 9, 9, 6],
      bossMaterial: 46,
      localSpecialty: 168,
      enemyDrop: [18, 30, 36],
    });
    expect(CHARACTER_ASCENSION_V1).toHaveLength(6);
  });

  test("uses exact per-level thresholds for an intermediate character delta", () => {
    expect(calculateCharacterRequirements({ level: 37, ascension: 3 }, { level: 43, ascension: 3 })).toMatchObject({
      characterXp: 277_375,
      mora: 55_475,
    });
  });

  test("calculates each base talent independently and aggregates only requested deltas", () => {
    expect(calculateTalentRequirements([1, 6, 9], [10, 8, 10])).toEqual({
      talentBook: [3, 21, 64],
      enemyDrop: [6, 22, 53],
      weeklyMaterial: 10,
      crown: 2,
      mora: 2_732_500,
    });
    expect(TALENT_REQUIREMENTS_V1).toHaveLength(9);
  });

  test.each([
    [3, 3_988_200, 503_820, [2, 6, 6, 3]],
    [4, 6_042_650, 754_265, [3, 9, 9, 4]],
    [5, 9_064_450, 1_131_445, [5, 14, 14, 6]],
  ] as const)("uses the explicit %s-star weapon curve", (rarity, xp, mora, domainMaterial) => {
    expect(calculateWeaponRequirements({ level: 1, ascension: 0 }, { level: 90, ascension: 6 }, rarity)).toMatchObject({
      weaponXp: xp,
      mora,
      domainMaterial,
    });
    expect(WEAPON_REQUIREMENTS_V1[rarity].rarity).toBe(rarity);
  });

  test("calculates an arbitrary partial weapon delta from exact XP and discrete phase rows", () => {
    expect(calculateWeaponRequirements({ level: 40, ascension: 2 }, { level: 80, ascension: 5 }, 4)).toEqual({
      weaponXp: 3_070_050,
      mora: 392_005,
      domainMaterial: [0, 6, 9, 0],
      eliteMaterial: [0, 18, 9],
      enemyDrop: [0, 15, 6],
    });
  });

  test.each([{ level: 41, ascension: 1 }, { level: 20, ascension: 2 }, { level: 90, ascension: 5 }])(
    "rejects illegal weapon level/ascension point $level/$ascension",
    (point) => {
      expect(() => weaponPlanSchema.parse({ owned: { rarity: 4, currentLevel: point.level, currentAscension: point.ascension, targetLevel: 90, targetAscension: 6 } })).toThrow();
    },
  );
});
