import { gradeAmountsSchema, materialInventorySchema, type GradeAmounts, type MaterialInventory, type WeeklyConversion } from "../shared/inventory";
import type { MaterialPreview } from "../shared/material-use";

const assertGradeAmounts = (value: readonly number[], label: string): void => {
  if (!gradeAmountsSchema.safeParse(value).success) throw new RangeError(`${label} must contain finite non-negative integers`);
};

export type MaterialAllocation = Readonly<{
  allocated: number[];
  crafted: number[];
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
  const crafted = Array<number>(length).fill(0);
  const missing = Array<number>(length).fill(0);

  // Pass 1: satisfy each grade directly using owned stock of that same grade.
  for (let grade = 0; grade < length; grade += 1) {
    const required = requirements[grade] ?? 0;
    const direct = Math.min(remaining[grade] ?? 0, required);
    remaining[grade] = (remaining[grade] ?? 0) - direct;
    allocated[grade] = direct;
    missing[grade] = required - direct;
  }

  // Pass 2: craft surplus lower-grade stock upward 3:1 to cover remaining higher-grade shortages.
  for (let grade = length - 1; grade >= 1; grade -= 1) {
    const needed = missing[grade] ?? 0;
    for (let count = 0; count < needed; count += 1) {
      if (!obtainOne(remaining, grade)) break;
      allocated[grade]! += 1;
      crafted[grade]! += 1;
      missing[grade]! -= 1;
    }
  }

  return { allocated, crafted, missing, remaining };
}

export type QueueRequirement = Readonly<{
  id: string; requirements: MaterialInventory; weeklyConversions?: readonly WeeklyConversion[] | undefined;
}>;

/** Reserve earlier plans virtually. Only the raw ingredients spent on this upgrade leave Inventory. */
export function previewMaterialUse(inventory: MaterialInventory, earlier: readonly QueueRequirement[], requirements: MaterialInventory,
  plannedConversions: readonly WeeklyConversion[] = []): MaterialPreview {
  const { remainingInventory } = allocateInventorySequentially(earlier, inventory);
  const materials = Object.entries(requirements).flatMap(([materialId, required]) => {
    if (!required.some(n => n > 0)) return [];
    const available = remainingInventory[materialId] ?? [];
    const { remaining, crafted, missing } = allocateMaterialWithCrafting(available, required);
    const spend = remaining.map((left, i) => (available[i] ?? 0) - left);
    // A partial upgrade uses direct stock first and only as much of this plan's
    // reserved conversion as needed. A converted output is never debited twice.
    const weeklyConversions: WeeklyConversion[] = [];
    for (const conversion of plannedConversions) {
      if (conversion.to !== materialId || !missing[0]) continue;
      const quantity = Math.min(missing[0], conversion.quantity);
      missing[0] -= quantity;
      weeklyConversions.push({ ...conversion, quantity });
    }
    return [{ materialId, required, available, spend, crafted, missing,
      ...(weeklyConversions.length && { weeklyConversions }) }];
  });
  return { materials, canApply: materials.length > 0 && materials.every(row => row.missing.every(n => n === 0)) };
}

export function allocateInventorySequentially(
  queue: readonly QueueRequirement[],
  inventory: MaterialInventory,
): Readonly<{
  allocations: ReadonlyArray<Readonly<{ id: string; missing: Record<string, number[]>; crafted: Record<string, number[]> }>>;
  remainingInventory: Record<string, number[]>;
}> {
  if (!materialInventorySchema.safeParse(inventory).success) throw new RangeError("Inventory must contain finite non-negative integer amounts");
  for (const entry of queue) {
    if (!materialInventorySchema.safeParse(entry.requirements).success) throw new RangeError(`Requirements for ${entry.id} are invalid`);
  }
  const remainingInventory = Object.fromEntries(Object.entries(inventory).map(([item, amounts]) => [item, [...amounts]]));
  const allocations = queue.map((entry) => {
    const missing: Record<string, number[]> = {};
    const crafted: Record<string, number[]> = {};
    for (const [item, required] of Object.entries(entry.requirements)) {
      const result = allocateMaterialWithCrafting(remainingInventory[item] ?? Array<number>(required.length).fill(0), required);
      remainingInventory[item] = result.remaining;
      missing[item] = result.missing;
      crafted[item] = result.crafted;
    }
    for (const { from, to, quantity } of entry.weeklyConversions ?? []) {
      if ((remainingInventory[from]?.[0] ?? 0) < quantity || (missing[to]?.[0] ?? 0) < quantity) {
        throw new RangeError("Weekly conversion exceeds the available stock or shortage");
      }
      remainingInventory[from]![0]! -= quantity;
      missing[to]![0]! -= quantity;
    }
    return { id: entry.id, missing, crafted };
  });
  return { allocations, remainingInventory };
}
