import { getWeeklyBossRate, weeklyClaimCosts, type WeeklyRateSettings } from "../../domain/rates";
import type { QueueRequirement } from "../../domain/inventory";
import { allocateWeeklyDrops } from "../../domain/weekly-drops";
import type { MaterialInventory, WeeklyConversion } from "../../shared/inventory";
import { addDays, weekKey, weeklyDiscountsLeft } from "../../domain/scheduler";
import type { ApiSettings, WeeklyBoss, WeeklyOverview } from "../../shared/api";
import { materialLocalAssetUrl } from "../../shared/assets";
import type { DailyTask } from "../../shared/scheduler";
import { weeklyArtwork, weeklySource } from "../providers/weekly-sources";
import type { MaterialSource } from "./schemas";

type Drop = WeeklyBoss["drops"][number];

// Only verified weekly sources can share drops. Use the same identity as the
// weekly claim, including legacy material IDs and multi-phase encounters.
export function planWeeklyConversions(queue: readonly QueueRequirement[], inventory: MaterialInventory, sources: readonly MaterialSource[]) {
  const bosses = new Map<string, Map<string, number>>();
  for (const source of sources) {
    if (source.kind !== "weeklyBoss") continue;
    const id = source.weeklyMaterialId;
    const boss = weeklySource(source.sourceId, id);
    const stock = bosses.get(boss) ?? new Map<string, number>();
    stock.set(id, inventory[id]?.[0] ?? 0);
    bosses.set(boss, stock);
  }
  const planned = new Map<string, WeeklyConversion[]>();
  for (const stock of bosses.values()) {
    if (stock.size < 2) continue;
    const needs = queue.flatMap(({ id, requirements }) => Array.from(stock.keys()).flatMap(materialId => {
      const required = requirements[materialId]?.[0] ?? 0;
      return required ? [{ id, materialId, required }] : [];
    }));
    allocateWeeklyDrops(stock, needs).forEach(({ conversions }, i) => {
      if (!conversions.length) return;
      const { id } = needs[i]!;
      planned.set(id, [...(planned.get(id) ?? []), ...conversions]);
    });
  }
  return planned;
}

export function weeklyOverview(day: string, settings: ApiSettings & WeeklyRateSettings, checks: readonly DailyTask[],
  sources: readonly MaterialSource[], materials: readonly Drop[]): WeeklyOverview {
  const start = weekKey(day, 1);
  const claims = new Map<string, DailyTask>();
  for (const row of checks) {
    if (row.checked && row.kind === "weeklyBoss") claims.set(row.sourceId, row);
  }
  const grouped = new Map<string, Drop[]>();
  const monsters = new Map<string, { name: string; icon: string }>();
  // Only real farming sources are claimable. A prerelease drop alone isn't a boss.
  for (const source of sources) {
    if (source.kind !== "weeklyBoss") continue;
    const materialId = source.weeklyMaterialId;
    const id = weeklySource(source.sourceId, materialId);
    if (source.monster) monsters.set(id, source.monster);
    const material = materials.find((m) => m.materialId === materialId);
    if (!material) continue;
    const drops = grouped.get(id) ?? [];
    drops.push({ materialId, name: material.name, imageUrl: materialLocalAssetUrl(material.imageUrl, materialId) });
    grouped.set(id, drops);
  }
  // Keep Undo reachable if a sync retires a source or the original plan is removed.
  for (const id of claims.keys()) if (!grouped.has(id)) grouped.set(id, []);
  const bosses = Array.from(grouped, ([sourceId, drops]) => {
    const receipt = claims.get(sourceId);
    const rate = getWeeklyBossRate(sourceId, settings);
    const monster = monsters.get(sourceId);
    const name = sourceId.startsWith("monster:") ? monster?.name ?? "Weekly boss"
      : /^\d+$/.test(sourceId) ? drops[0]?.name ?? "Weekly boss" : sourceId;
    return {
      sourceId, name, artwork: weeklyArtwork(sourceId, monster?.icon), drops,
      rate: rate ? {
        kind: rate.kind, bossLevel: rate.bossLevel, mean: rate.weeklyMaterial.mean,
        automatic: rate.kind === "andrius" || settings.weeklyDomainLevels?.[sourceId] !== rate.bossLevel,
      } : null,
      ...(receipt && { claim: { id: receipt.id, day: receipt.day, resin: receipt.resin,
        ...(receipt.bossLevel && { bossLevel: receipt.bossLevel }),
        ...(receipt.drops && { drops: receipt.drops }) } }),
    };
  });
  const { discountedResinCost, standardResinCost } = weeklyClaimCosts;
  return { start, reset: addDays(start, 7), bosses, discountsLeft: weeklyDiscountsLeft(settings, checks),
    discountedCost: discountedResinCost, standardCost: standardResinCost };
}
