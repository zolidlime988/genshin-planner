import type { DailyTask, EliteDrops } from "../shared/scheduler";
import { getEliteBossRate } from "./rates";

export function validEliteDrops(task: DailyTask, drops: EliteDrops) {
  const { elite } = task;
  if (task.kind !== "eliteBoss" || !elite || drops.boss.length !== task.runs ||
    (task.materialId !== elite.bossMaterialId && task.materialId !== elite.gemMaterialId) ||
    (drops.share && elite.worldLevel !== 9)) return false;
  const source = getEliteBossRate(elite.worldLevel);
  if (source.status === "blocked" || task.resin !== source.rate.resinCost * task.runs) return false;
  const { min, max } = source.rate.bossMaterial;
  return drops.boss.every(value => value >= min && value <= max)
    && drops.gems.every(row => row.materialId !== elite.bossMaterialId);
}

export function sameEliteDrops(a: EliteDrops, b: EliteDrops) {
  return a.share === b.share && a.boss.length === b.boss.length && a.boss.every((n, i) => b.boss[i] === n)
    && a.gems.length === b.gems.length && a.gems.every(row =>
      b.gems.some(other => row.materialId === other.materialId && row.amounts.every((n, i) => other.amounts[i] === n)));
}
