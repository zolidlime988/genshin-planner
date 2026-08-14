import { z } from "zod";

export const prioritySchema = z.enum(["Must", "Next", "Later"]);
export const queueItemSchema = z.object({
  id: z.string().min(1),
  priority: prioritySchema,
  expectedResin: z.number().int().nonnegative(),
});
export const queueOrderSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("automatic") }),
  z.object({ mode: z.literal("manual"), ids: z.array(z.string().min(1)) }),
]);

export type Priority = z.infer<typeof prioritySchema>;
export type QueueItem = z.infer<typeof queueItemSchema>;
export type QueueOrder = z.infer<typeof queueOrderSchema>;
