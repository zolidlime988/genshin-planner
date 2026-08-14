import { z } from "zod";

export const gradeAmountSchema = z.number().finite().int().nonnegative();
export const gradeAmountsSchema = z.array(gradeAmountSchema);
export const materialInventorySchema = z.record(z.string().min(1), gradeAmountsSchema);

export type GradeAmounts = z.infer<typeof gradeAmountsSchema>;
export type MaterialInventory = z.infer<typeof materialInventorySchema>;
