import type { WeeklyConversion } from "../shared/inventory";

type DropNeed = { materialId: string; required: number };

/** One verified boss at a time. Allocate coverage in queue order, then minimize conversions. */
export function allocateWeeklyDrops(owned: ReadonlyMap<string, number>, needs: readonly DropNeed[]) {
  const stock = new Map(owned);
  let total = 0;
  for (const amount of stock.values()) total += amount;
  // Reserve exact matches for the units each plan can cover. This keeps a later
  // plan's matching drop intact when the earlier plan can use a spare instead.
  const rows = needs.map(({ materialId, required }) => {
    const covered = Math.min(required, total);
    total -= covered;
    const available = stock.get(materialId) ?? 0;
    const direct = Math.min(available, covered);
    stock.set(materialId, available - direct);
    return { materialId, direct, missing: required - covered, toConvert: covered - direct };
  });
  const donors = [...stock.keys()].sort();
  return rows.map(({ materialId, direct, missing, toConvert }) => {
    const conversions: WeeklyConversion[] = [];
    for (const from of donors) {
      if (!toConvert) break;
      const available = stock.get(from)!;
      const quantity = Math.min(toConvert, available);
      if (!quantity) continue;
      conversions.push({ from, to: materialId, quantity });
      stock.set(from, available - quantity);
      toConvert -= quantity;
    }
    return { direct, missing, conversions };
  });
}
