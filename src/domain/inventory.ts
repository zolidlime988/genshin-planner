import { gradeAmountsSchema, materialInventorySchema, type GradeAmounts, type MaterialInventory } from "../shared/inventory";

const assertGradeAmounts = (value: readonly number[], label: string): void => {
  if (!gradeAmountsSchema.safeParse(value).success) throw new RangeError(`${label} must contain finite non-negative integers`);
};

export type MaterialAllocation = Readonly<{
  allocated: number[];
  missing: number[];
  remaining: number[];
}>;

const obtainOne = (stock: number[], grade: number): boolean => {
  if ((stock[grade] ?? 0) >= 1) {
    stock[grade]!--;
    return true;
  }
  if (grade === 0) return false;
  const snapshot = [...stock];
  for (let count = 0; count < 3; count += 1) {
    if (!obtainOne(stock, grade - 1)) {
      stock.splice(0, stock.length, ...snapshot);
      return false;
    }
  }
  return true;
};

export function allocateMaterialWithCrafting(inventory: GradeAmounts, requirements: GradeAmounts): MaterialAllocation {
  assertGradeAmounts(inventory, "Inventory");
  assertGradeAmounts(requirements, "Requirements");
  const length = Math.max(inventory.length, requirements.length);
  const remaining = Array.from({ length }, (_, index) => inventory[index] ?? 0);
  const allocated = Array<number>(length).fill(0);
  const missing = Array<number>(length).fill(0);
  for (let grade = length - 1; grade >= 0; grade -= 1) {
    const required = requirements[grade] ?? 0;
    for (let count = 0; count < required; count += 1) {
      if (obtainOne(remaining, grade)) allocated[grade]! += 1;
      else missing[grade]! += 1;
    }
  }
  return { allocated, missing, remaining };
}

export type QueueRequirement = Readonly<{ id: string; requirements: MaterialInventory }>;

export function allocateInventorySequentially(
  queue: readonly QueueRequirement[],
  inventory: MaterialInventory,
): Readonly<{
  allocations: ReadonlyArray<Readonly<{ id: string; missing: Record<string, number[]> }>>;
  remainingInventory: Record<string, number[]>;
}> {
  if (!materialInventorySchema.safeParse(inventory).success) throw new RangeError("Inventory must contain finite non-negative integer amounts");
  for (const entry of queue) {
    if (!materialInventorySchema.safeParse(entry.requirements).success) throw new RangeError(`Requirements for ${entry.id} are invalid`);
  }
  const remainingInventory = Object.fromEntries(Object.entries(inventory).map(([item, amounts]) => [item, [...amounts]]));
  const allocations = queue.map((entry) => {
    const missing: Record<string, number[]> = {};
    for (const [item, required] of Object.entries(entry.requirements)) {
      const result = allocateMaterialWithCrafting(remainingInventory[item] ?? Array<number>(required.length).fill(0), required);
      remainingInventory[item] = result.remaining;
      missing[item] = result.missing;
    }
    return { id: entry.id, missing };
  });
  return { allocations, remainingInventory };
}
