import type { FourGradeMaterialVector, MaterialVector, ProgressionPoint, WeaponRarity } from "../shared/progression";
import { WEAPON_REQUIREMENTS_V1, type WeaponCurve } from "./weapon-master";
export { WEAPON_REQUIREMENTS_V1 } from "./weapon-master";

type CharacterAscensionCost = Readonly<{
  phase: number;
  requiredLevel: number;
  mora: number;
  gem: FourGradeMaterialVector;
  bossMaterial: number;
  localSpecialty: number;
  enemyDrop: MaterialVector;
}>;

/** Released-character progression curve, game version 5.8. Material IDs are character-specific. */
export const CHARACTER_ASCENSION_V1: readonly CharacterAscensionCost[] = [
  { phase: 1, requiredLevel: 20, mora: 20_000, gem: [1, 0, 0, 0], bossMaterial: 0, localSpecialty: 3, enemyDrop: [3, 0, 0] },
  { phase: 2, requiredLevel: 40, mora: 40_000, gem: [0, 3, 0, 0], bossMaterial: 2, localSpecialty: 10, enemyDrop: [15, 0, 0] },
  { phase: 3, requiredLevel: 50, mora: 60_000, gem: [0, 6, 0, 0], bossMaterial: 4, localSpecialty: 20, enemyDrop: [0, 12, 0] },
  { phase: 4, requiredLevel: 60, mora: 80_000, gem: [0, 0, 3, 0], bossMaterial: 8, localSpecialty: 30, enemyDrop: [0, 18, 0] },
  { phase: 5, requiredLevel: 70, mora: 100_000, gem: [0, 0, 6, 0], bossMaterial: 12, localSpecialty: 45, enemyDrop: [0, 0, 12] },
  { phase: 6, requiredLevel: 80, mora: 120_000, gem: [0, 0, 0, 6], bossMaterial: 20, localSpecialty: 60, enemyDrop: [0, 0, 24] },
];

/** Exact cumulative XP for every released character level (Character EXP table, game version 5.8). */
export const CHARACTER_LEVEL_XP_V1: Readonly<Record<number, number>> = Object.fromEntries([
  0, 1_000, 2_325, 4_025, 6_175, 8_800, 11_950, 15_675, 20_025, 25_025,
  30_725, 37_175, 44_400, 52_450, 61_375, 71_200, 81_950, 93_675, 106_400, 120_175,
  135_050, 151_850, 169_850, 189_100, 209_650, 231_525, 254_775, 279_425, 305_525, 333_100,
  362_200, 392_850, 425_100, 458_975, 494_525, 531_775, 570_750, 611_500, 654_075, 698_500,
  744_800, 795_425, 848_125, 902_900, 959_800, 1_018_875, 1_080_150, 1_143_675, 1_209_475, 1_277_600,
  1_348_075, 1_424_575, 1_503_625, 1_585_275, 1_669_550, 1_756_500, 1_846_150, 1_938_550, 2_033_725, 2_131_725,
  2_232_600, 2_341_550, 2_453_600, 2_568_775, 2_687_100, 2_808_625, 2_933_400, 3_061_475, 3_192_875, 3_327_650,
  3_465_825, 3_614_525, 3_766_900, 3_922_975, 4_082_800, 4_246_400, 4_413_825, 4_585_125, 4_760_350, 4_939_525,
  5_122_700, 5_338_925, 5_581_950, 5_855_050, 6_161_850, 6_506_450, 6_893_400, 7_327_825, 7_815_450, 8_362_650,
].map((xp, index) => [index + 1, xp]));

export type CharacterRequirements = Readonly<{
  characterXp: number;
  mora: number;
  gem: FourGradeMaterialVector;
  bossMaterial: number;
  localSpecialty: number;
  enemyDrop: MaterialVector;
}>;

const subtractVectors = <T extends readonly number[]>(left: T, right: T): T =>
  left.map((value, index) => value - (right[index] ?? 0)) as unknown as T;

const sumCharacterAscensions = (phase: number): Omit<CharacterRequirements, "characterXp"> => {
  const rows = CHARACTER_ASCENSION_V1.filter((row) => row.phase <= phase);
  return rows.reduce<Omit<CharacterRequirements, "characterXp">>(
    (total, row) => ({
      mora: total.mora + row.mora,
      gem: total.gem.map((amount, index) => amount + row.gem[index]!) as unknown as FourGradeMaterialVector,
      bossMaterial: total.bossMaterial + row.bossMaterial,
      localSpecialty: total.localSpecialty + row.localSpecialty,
      enemyDrop: total.enemyDrop.map((amount, index) => amount + row.enemyDrop[index]!) as unknown as MaterialVector,
    }),
    { mora: 0, gem: [0, 0, 0, 0], bossMaterial: 0, localSpecialty: 0, enemyDrop: [0, 0, 0] },
  );
};

const levelXpAt = (level: number): number => {
  const xp = CHARACTER_LEVEL_XP_V1[level];
  if (xp === undefined) throw new RangeError(`No verified character XP threshold for level ${level}`);
  return xp;
};

export function calculateCharacterRequirements(current: ProgressionPoint, target: ProgressionPoint): CharacterRequirements {
  if (target.level < current.level || target.ascension < current.ascension) throw new RangeError("Target cannot decrease progress");
  const xp = levelXpAt(target.level) - levelXpAt(current.level);
  const currentAscension = sumCharacterAscensions(current.ascension);
  const targetAscension = sumCharacterAscensions(target.ascension);
  return {
    characterXp: xp,
    mora: Math.ceil(xp / 5) + targetAscension.mora - currentAscension.mora,
    gem: subtractVectors(targetAscension.gem, currentAscension.gem),
    bossMaterial: targetAscension.bossMaterial - currentAscension.bossMaterial,
    localSpecialty: targetAscension.localSpecialty - currentAscension.localSpecialty,
    enemyDrop: subtractVectors(targetAscension.enemyDrop, currentAscension.enemyDrop),
  };
}

type TalentCost = Readonly<{
  targetLevel: number;
  mora: number;
  talentBook: MaterialVector;
  enemyDrop: MaterialVector;
  weeklyMaterial: number;
  crown: number;
}>;

export const TALENT_REQUIREMENTS_V1: readonly TalentCost[] = [
  { targetLevel: 2, mora: 12_500, talentBook: [3, 0, 0], enemyDrop: [6, 0, 0], weeklyMaterial: 0, crown: 0 },
  { targetLevel: 3, mora: 17_500, talentBook: [0, 2, 0], enemyDrop: [0, 3, 0], weeklyMaterial: 0, crown: 0 },
  { targetLevel: 4, mora: 25_000, talentBook: [0, 4, 0], enemyDrop: [0, 4, 0], weeklyMaterial: 0, crown: 0 },
  { targetLevel: 5, mora: 30_000, talentBook: [0, 6, 0], enemyDrop: [0, 6, 0], weeklyMaterial: 0, crown: 0 },
  { targetLevel: 6, mora: 37_500, talentBook: [0, 9, 0], enemyDrop: [0, 9, 0], weeklyMaterial: 0, crown: 0 },
  { targetLevel: 7, mora: 120_000, talentBook: [0, 0, 4], enemyDrop: [0, 0, 4], weeklyMaterial: 1, crown: 0 },
  { targetLevel: 8, mora: 260_000, talentBook: [0, 0, 6], enemyDrop: [0, 0, 6], weeklyMaterial: 1, crown: 0 },
  { targetLevel: 9, mora: 450_000, talentBook: [0, 0, 12], enemyDrop: [0, 0, 9], weeklyMaterial: 2, crown: 0 },
  { targetLevel: 10, mora: 700_000, talentBook: [0, 0, 16], enemyDrop: [0, 0, 12], weeklyMaterial: 2, crown: 1 },
];

export type TalentRequirements = Readonly<{
  talentBook: MaterialVector;
  enemyDrop: MaterialVector;
  weeklyMaterial: number;
  crown: number;
  mora: number;
}>;

export function calculateTalentRequirements(current: MaterialVector, target: MaterialVector): TalentRequirements {
  const total: { talentBook: number[]; enemyDrop: number[]; weeklyMaterial: number; crown: number; mora: number } = {
    talentBook: [0, 0, 0], enemyDrop: [0, 0, 0], weeklyMaterial: 0, crown: 0, mora: 0,
  };
  target.forEach((targetLevel, talentIndex) => {
    const currentLevel = current[talentIndex]!;
    if (targetLevel < currentLevel) throw new RangeError("Talent target cannot decrease");
    for (const cost of TALENT_REQUIREMENTS_V1) {
      if (cost.targetLevel > currentLevel && cost.targetLevel <= targetLevel) {
        total.mora += cost.mora;
        total.weeklyMaterial += cost.weeklyMaterial;
        total.crown += cost.crown;
        cost.talentBook.forEach((amount, index) => { total.talentBook[index] = total.talentBook[index]! + amount; });
        cost.enemyDrop.forEach((amount, index) => { total.enemyDrop[index] = total.enemyDrop[index]! + amount; });
      }
    }
  });
  return { ...total, talentBook: total.talentBook as unknown as MaterialVector, enemyDrop: total.enemyDrop as unknown as MaterialVector };
}

export type WeaponRequirements = Readonly<{
  weaponXp: number;
  mora: number;
  domainMaterial: FourGradeMaterialVector;
  eliteMaterial: MaterialVector;
  enemyDrop: MaterialVector;
}>;

const cumulativeWeapon = (curve: WeaponCurve, point: ProgressionPoint): WeaponRequirements => {
  const xp = curve.levelXp[point.level];
  if (xp === undefined) throw new RangeError(`No verified ${curve.rarity}-star weapon XP threshold for level ${point.level}`);
  const rows = curve.ascensions.filter((row) => row.phase <= point.ascension);
  const sum = <T extends readonly number[]>(field: "domainMaterial" | "eliteMaterial" | "enemyDrop", empty: T): T => rows.reduce(
    (total, row) => total.map((amount, index) => amount + row[field][index]!) as unknown as T,
    empty,
  );
  return {
    weaponXp: xp,
    mora: Math.ceil(xp / 10) + rows.reduce((total, row) => total + row.mora, 0),
    domainMaterial: sum("domainMaterial", [0, 0, 0, 0]),
    eliteMaterial: sum("eliteMaterial", [0, 0, 0]),
    enemyDrop: sum("enemyDrop", [0, 0, 0]),
  };
};

export function calculateWeaponRequirements(current: ProgressionPoint, target: ProgressionPoint, rarity: WeaponRarity): WeaponRequirements {
  const legal = (point: ProgressionPoint): boolean => point.level >= [1,20,40,50,60,70,80][point.ascension]! && point.level <= [20,40,50,60,70,80,90][point.ascension]!;
  if (!legal(current) || !legal(target)) throw new RangeError("Weapon level and ascension must form legal progression points");
  if (target.level < current.level || target.ascension < current.ascension) throw new RangeError("Target cannot decrease progress");
  const from = cumulativeWeapon(WEAPON_REQUIREMENTS_V1[rarity], current);
  const to = cumulativeWeapon(WEAPON_REQUIREMENTS_V1[rarity], target);
  return {
    weaponXp: to.weaponXp - from.weaponXp,
    mora: to.mora - from.mora,
    domainMaterial: subtractVectors(to.domainMaterial, from.domainMaterial),
    eliteMaterial: subtractVectors(to.eliteMaterial, from.eliteMaterial),
    enemyDrop: subtractVectors(to.enemyDrop, from.enemyDrop),
  };
}
