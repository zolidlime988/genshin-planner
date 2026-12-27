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

export const dailyTaskSchema = z.object({
  id: z.string(), day: z.string(), planId: z.string(), sourceId: z.string(), materialId: z.string(),
  kind: z.enum(["mastery", "forgery", "weeklyBoss", "eliteBoss", "experienceLey", "moraLey"]),
  runs: z.number().int().positive(), resin: z.number().int().positive(),
  discounts: z.number().int().nonnegative(), checked: z.boolean(),
  characterName: z.string().optional(),
  bossLevel: z.number().int().positive().optional(),
  drops: weeklyDropsSchema.optional(),
});
export type DailyTask = z.infer<typeof dailyTaskSchema>;
