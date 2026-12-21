import type { ApiQueueItem, WeeklyBoss, WeeklyOverview } from "./api";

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
