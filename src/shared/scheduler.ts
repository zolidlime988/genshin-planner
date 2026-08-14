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
