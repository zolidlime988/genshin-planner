import { z } from "zod";

const levelSchema = z.number().int().min(1).max(90);
const ascensionSchema = z.number().int().min(0).max(6);
const talentSchema = z.number().int().min(1).max(10);
const legalWeaponPoint = (level: number, ascension: number): boolean => {
  const minimum = [1, 20, 40, 50, 60, 70, 80][ascension];
  const maximum = [20, 40, 50, 60, 70, 80, 90][ascension];
  return minimum !== undefined && maximum !== undefined && level >= minimum && level <= maximum;
};

export const progressionPointSchema = z.object({
  level: levelSchema,
  ascension: ascensionSchema,
});

export const characterProgressSchema = progressionPointSchema.extend({
  talents: z.tuple([talentSchema, talentSchema, talentSchema]),
});

export const characterPlanSchema = z
  .object({ current: characterProgressSchema, target: characterProgressSchema })
  .superRefine(({ current, target }, context) => {
    if (target.level < current.level || target.ascension < current.ascension) {
      context.addIssue({ code: "custom", message: "Character target cannot be behind current progress" });
    }
    target.talents.forEach((talent, index) => {
      if (talent < current.talents[index]!) {
        context.addIssue({ code: "custom", message: `Talent ${index + 1} target cannot decrease` });
      }
    });
  });

export const weaponDeltaSchema = z
  .object({
    rarity: z.union([z.literal(3), z.literal(4), z.literal(5)]),
    currentLevel: levelSchema,
    currentAscension: ascensionSchema,
    targetLevel: levelSchema,
    targetAscension: ascensionSchema,
  })
  .superRefine((weapon, context) => {
    if (!legalWeaponPoint(weapon.currentLevel, weapon.currentAscension)) {
      context.addIssue({ code: "custom", message: "Current weapon level and ascension are not a legal progression point" });
    }
    if (!legalWeaponPoint(weapon.targetLevel, weapon.targetAscension)) {
      context.addIssue({ code: "custom", message: "Target weapon level and ascension are not a legal progression point" });
    }
    if (weapon.targetLevel < weapon.currentLevel || weapon.targetAscension < weapon.currentAscension) {
      context.addIssue({ code: "custom", message: "Weapon target cannot be behind current progress" });
    }
  });

export const weaponPlanSchema = z.object({
  owned: weaponDeltaSchema.optional(),
  planned: weaponDeltaSchema.optional(),
});

/** Display metadata is attached by the API; progression calculations ignore it. */
export type WeaponDisplay = Readonly<{
  instanceId: string;
  weaponId: string;
  name: string;
  imageUrl: string | null;
  rarity: 3 | 4 | 5;
  refinement: number;
  currentLevel: number;
  currentAscension: number;
  targetLevel: number;
  targetAscension: number;
}>;

export type ProgressionPoint = z.infer<typeof progressionPointSchema>;
export type CharacterProgress = z.infer<typeof characterProgressSchema>;
export type CharacterPlan = z.infer<typeof characterPlanSchema>;
export type WeaponDelta = z.infer<typeof weaponDeltaSchema>;
export type WeaponPlan = z.infer<typeof weaponPlanSchema>;
export type WeaponRarity = WeaponDelta["rarity"];

export type MaterialVector = readonly [number, number, number];
export type FourGradeMaterialVector = readonly [number, number, number, number];
