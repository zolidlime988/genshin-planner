import { z } from "zod";

export const gradeAmountSchema = z.number().finite().int().nonnegative();
export const gradeAmountsSchema = z.array(gradeAmountSchema);
export const materialInventorySchema = z.record(z.string().min(1), gradeAmountsSchema);
export const weeklyConversionSchema = z.object({
  from: z.string().min(1), to: z.string().min(1), quantity: z.number().int().positive(),
});

export type GradeAmounts = z.infer<typeof gradeAmountsSchema>;
export type MaterialInventory = z.infer<typeof materialInventorySchema>;
export type WeeklyConversion = z.infer<typeof weeklyConversionSchema>;
