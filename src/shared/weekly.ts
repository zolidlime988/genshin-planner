import type { ApiQueueItem, WeeklyBoss, WeeklyOverview } from "./api";
import type { WeeklyConversion } from "./inventory";

export function conversionCount(conversions: readonly WeeklyConversion[] = [], target?: string) {
  return conversions.reduce((count, row) => count + (!target || row.to === target ? row.quantity : 0), 0);
}

// Each allocation is specific to a plan, even when two plans need the same drop.
export function weeklyNeeds(boss: WeeklyBoss, queue: readonly ApiQueueItem[]) {
  return queue.flatMap((plan) => boss.drops.flatMap((drop) => {
    const { allocationMissing, allocationRequired } = plan.estimate;
    const missing = allocationMissing[drop.materialId]?.[0] ?? 0;
    const required = allocationRequired?.[drop.materialId]?.[0] ?? missing;
    return required > 0 ? [{ plan, drop, required, missing }] : [];
  }));
}

export const nextClaimCost = (week: WeeklyOverview) =>
  week.discountsLeft > 0 ? week.discountedCost : week.standardCost;

// A synced drop can coexist with the old demo ID. Keep both IDs for plan
// allocations, but show its canonical icon only once in the rewards list.
export function possibleRewards(boss: WeeklyBoss) {
  const drops = new Map<string, WeeklyBoss["drops"][number]>();
  for (const drop of boss.drops) {
    if (!drops.has(drop.name) || /^\d+$/.test(drop.materialId)) drops.set(drop.name, drop);
  }
  return Array.from(drops.values());
}
