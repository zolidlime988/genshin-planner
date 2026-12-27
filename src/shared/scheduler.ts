import { z } from "zod";

export const availabilitySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("always") }),
  z.object({ kind: z.literal("domain"), weekdays: z.array(z.number().int().min(0).max(6)) }),
  z.object({ kind: z.literal("weekly"), sourceId: z.string().min(1).optional(), maxClaimsPerWeek: z.number().int().positive() }),
]);

export const scheduledTaskInputSchema = z.object({
  id: z.string().min(1),
  runs: z.number().int().nonnegative(),
  resinPerRun: z.number().int().positive(),
  discountedResinPerRun: z.number().int().positive().optional(),
  availability: availabilitySchema,
});

export type Availability = z.infer<typeof availabilitySchema>;
export type ScheduledTaskInput = z.infer<typeof scheduledTaskInputSchema>;

export const weeklyDropsSchema = z.array(z.strictObject({
  materialId: z.string().min(1), quantity: z.number().int().positive(),
})).min(1).refine((drops) => new Set(drops.map((drop) => drop.materialId)).size === drops.length);
export type WeeklyDrops = z.infer<typeof weeklyDropsSchema>;

// One observation per 40-Resin claim. Gem amounts are totals across those
// claims in Inventory order (Sliver first). An empty list means unreported.
// At most five runs fit in the daily Resin cap. Guard against pasted bag
// balances or IDs in a per-task field before they enter the shared totals.
export const maxGemEntry = 99;
const gemCount = z.int().min(0).max(maxGemEntry);
export const eliteDropsSchema = z.strictObject({
  boss: z.array(z.int().positive()).min(1).max(5),
  gems: z.array(z.strictObject({
    materialId: z.string().min(1),
    amounts: z.tuple([gemCount, gemCount, gemCount, gemCount]).refine(row => row.some(n => n > 0)),
  })).refine(rows => new Set(rows.map(row => row.materialId)).size === rows.length),
  share: z.boolean(),
});
export type EliteDrops = z.infer<typeof eliteDropsSchema>;
export type EliteSampleSummary = {
  runs: number; threes: number; fours: number; gemRuns: number;
  slivers: number; fragments: number; chunks: number; gemstones: number;
};

export const dailyTaskSchema = z.object({
  id: z.string(), day: z.string(), planId: z.string(), sourceId: z.string(), materialId: z.string(),
  kind: z.enum(["mastery", "forgery", "weeklyBoss", "eliteBoss", "experienceLey", "moraLey"]),
  runs: z.number().int().positive(), resin: z.number().int().positive(),
  discounts: z.number().int().nonnegative(), checked: z.boolean(),
  characterName: z.string().optional(),
  bossLevel: z.number().int().positive().optional(),
  drops: weeklyDropsSchema.optional(),
  elite: z.strictObject({
    worldLevel: z.int().min(0).max(9), bossMaterialId: z.string().min(1), gemMaterialId: z.string().min(1),
  }).optional(),
  eliteDrops: eliteDropsSchema.optional(),
});
export type DailyTask = z.infer<typeof dailyTaskSchema>;
