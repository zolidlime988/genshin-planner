import { z } from "zod";

import { materialInventorySchema, weeklyConversionSchema } from "../../shared/inventory";
import { prioritySchema, queueOrderSchema } from "../../shared/planning";
import { dailyTaskSchema } from "../../shared/scheduler";

const pointSchema = z.object({ level: z.number().int().min(1).max(90), ascension: z.number().int().min(0).max(6) });
const characterProgressSchema = pointSchema.extend({ talents: z.tuple([z.number().int().min(1).max(10), z.number().int().min(1).max(10), z.number().int().min(1).max(10)]) });
const weaponDeltaSchema = z.object({
  weaponId: z.string().min(1), rarity: z.union([z.literal(3), z.literal(4), z.literal(5)]),
  currentLevel: z.number().int().min(1).max(90), currentAscension: z.number().int().min(0).max(6),
  targetLevel: z.number().int().min(1).max(90), targetAscension: z.number().int().min(0).max(6),
});

export const persistedPlanEstimateSchema = z.object({
  id: z.string().min(1), characterId: z.string().min(1), priority: prioritySchema, orderIndex: z.number().int().nonnegative(),
  current: characterProgressSchema, target: characterProgressSchema,
  weapon: z.object({ owned: weaponDeltaSchema.optional(), planned: weaponDeltaSchema.optional() }).optional(),
});

const materialIdSchema = z.string().min(1);
export const characterMaterialMappingsSchema = z.object({
  characterXp: materialIdSchema, mora: materialIdSchema, gem: materialIdSchema, bossMaterial: materialIdSchema.optional(),
  localSpecialty: materialIdSchema, enemyDrop: materialIdSchema, talentBook: materialIdSchema,
  talentEnemyDrop: materialIdSchema, weeklyMaterial: materialIdSchema, crown: materialIdSchema,
  talentBookSchedule: z.array(z.object({
    targetLevel: z.number().int().min(2).max(10), materialId: materialIdSchema, grade: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  })).length(9).optional(),
});
export const weaponMaterialMappingsSchema = z.object({
  weaponXp: materialIdSchema, mora: materialIdSchema, domainMaterial: materialIdSchema, eliteMaterial: materialIdSchema, enemyDrop: materialIdSchema,
});
const aggregateSchema = z.record(z.string(), z.number().finite().nonnegative());
export const characterRequirementRecordSchema = z.object({
  characterId: materialIdSchema, releaseState: z.enum(["released", "prerelease"]), mappings: characterMaterialMappingsSchema,
  prerelease: z.object({ aggregate: aggregateSchema, levels: z.array(aggregateSchema) }).optional(),
});
export const weaponRequirementRecordSchema = z.object({ weaponId: materialIdSchema, mappings: weaponMaterialMappingsSchema });

export const materialSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("mastery"), materialId: materialIdSchema, difficulty: z.number().int(), weekdays: z.array(z.number().int().min(0).max(6)) }),
  z.object({ kind: z.literal("forgery"), materialId: materialIdSchema, difficulty: z.number().int(), weekdays: z.array(z.number().int().min(0).max(6)) }),
  z.object({ kind: z.literal("eliteBoss"), sourceId: materialIdSchema, bossMaterialId: materialIdSchema, gemMaterialId: materialIdSchema }),
  z.object({ kind: z.literal("weeklyBoss"), sourceId: materialIdSchema, weeklyMaterialId: materialIdSchema,
    // Historical snapshots have a fixed AR. V2 resolves the encounter at estimate time.
    gemMaterialId: materialIdSchema.optional(), adventureRank: z.number().int().min(1).max(60).optional(),
    monster: z.object({ id: z.string().regex(/^\d+$/), name: z.string().min(1), icon: z.string().regex(/^UI_MonsterIcon_[A-Za-z0-9_]+$/) }).optional() }),
  z.object({ kind: z.literal("moraLey"), materialId: materialIdSchema }),
  z.object({ kind: z.literal("experienceLey"), materialId: materialIdSchema }),
  z.object({ kind: z.literal("nonResin"), materialId: materialIdSchema }),
]);

export const domainLevelSchema = z.union([z.literal(70), z.literal(80), z.literal(90)]);
export const weeklyDomainLevelsSchema = z.record(z.string().min(1), domainLevelSchema);
export const estimateSettingsSchema = z.object({
  weeklyDomainLevels: weeklyDomainLevelsSchema.optional(),
  worldLevel: z.number().int().min(0).max(11), adventureRank: z.number().int().min(1).max(60),
  serverRegion: z.enum(["America", "Europe", "Asia", "TW_HK_MO"]), serverTimeZone: z.string().min(1),
  resinPerDay: z.number().int().nonnegative().default(180), resinCap: z.number().int().positive().default(200),
  weeklyDiscountedClaims: z.number().int().min(0).max(3).default(3), remainingDiscountedClaims: z.number().int().min(0).max(3).default(3),
  resetHour: z.number().int().min(0).max(23).default(4),
});

export const estimateBootstrapInputSchema = z.object({
  asOf: z.string().datetime({ offset: true }), settings: estimateSettingsSchema, queue: queueOrderSchema,
  inventory: materialInventorySchema, plans: z.array(persistedPlanEstimateSchema),
  characterRequirements: z.array(characterRequirementRecordSchema), weaponRequirements: z.array(weaponRequirementRecordSchema),
  sources: z.array(materialSourceSchema),
  checks: z.array(dailyTaskSchema).default([]),
  resinEmptyToday: z.boolean().default(false),
});

const scenarioResinSchema = z.object({ expected: z.number().int().nonnegative(), best: z.number().int().nonnegative(), conservative: z.number().int().nonnegative() });
const runSchema = z.object({ runs: z.number().int().nonnegative(), resin: z.number().int().nonnegative(), label: z.string() });
const boundSchema = z.union([runSchema, z.object({ status: z.literal("unavailable"), label: z.string() })]);
export const materialEstimateViewSchema = z.object({ expected: runSchema, best: boundSchema, conservative: boundSchema });
export const planEstimateViewSchema = z.object({
  id: z.string(), characterId: z.string(), priority: prioritySchema, requirements: materialInventorySchema,
  allocation: z.object({ missing: materialInventorySchema, crafted: materialInventorySchema.optional() }),
  weeklyConversions: z.array(weeklyConversionSchema).optional(),
  materials: z.array(z.object({ materialId: z.string(), kind: z.string(), missing: z.array(z.number().int().nonnegative()), estimate: materialEstimateViewSchema.optional() })),
  resin: scenarioResinSchema, blockers: z.array(z.string()), canStartDate: z.string(), completionDate: z.string(),
});
export const estimatesViewSchema = z.object({
  today: z.object({ day: z.string(), budget: z.number(), spent: z.number(), resinEmpty: z.boolean(), tasks: z.array(dailyTaskSchema) }),
  queue: z.object({ mode: z.enum(["automatic", "manual"]), ids: z.array(z.string()) }), plans: z.array(planEstimateViewSchema),
  totals: z.object({ resin: scenarioResinSchema, blockers: z.array(z.string()), completionDate: z.string() }),
});

export type EstimateBootstrapInput = z.input<typeof estimateBootstrapInputSchema>;
export type ParsedEstimateBootstrapInput = z.output<typeof estimateBootstrapInputSchema>;
export type PersistedPlanEstimate = z.infer<typeof persistedPlanEstimateSchema>;
export type MaterialSource = z.infer<typeof materialSourceSchema>;
export type MaterialEstimateView = z.infer<typeof materialEstimateViewSchema>;
export type PlanEstimateView = z.infer<typeof planEstimateViewSchema>;
export type EstimatesView = z.infer<typeof estimatesViewSchema>;
