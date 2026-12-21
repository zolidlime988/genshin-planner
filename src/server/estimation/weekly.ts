import { CAPTURED_RATE_MASTER_V1 } from "../../domain/rates";
import { addDays, weekKey, weeklyDiscountsLeft } from "../../domain/scheduler";
import type { ApiSettings, WeeklyBoss, WeeklyOverview } from "../../shared/api";
import { materialLocalAssetUrl } from "../../shared/assets";
import type { DailyTask } from "../../shared/scheduler";
import { weeklyArtwork, weeklySource } from "../providers/weekly-sources";
import type { MaterialSource } from "./schemas";

type Drop = WeeklyBoss["drops"][number];

export function weeklyOverview(day: string, settings: ApiSettings, checks: readonly DailyTask[],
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
    const monster = monsters.get(sourceId);
    const name = sourceId.startsWith("monster:") ? monster?.name ?? "Weekly boss"
      : /^\d+$/.test(sourceId) ? drops[0]?.name ?? "Weekly boss" : sourceId;
    return {
      sourceId, name, artwork: weeklyArtwork(sourceId, monster?.icon), drops,
      ...(receipt && { claim: { id: receipt.id, day: receipt.day, resin: receipt.resin,
        ...(receipt.drops && { drops: receipt.drops }) } }),
    };
  });
  // Claim costs are identical across AR tiers. The drop estimates still use each source's tier.
  const { discountedResinCost, standardResinCost } = CAPTURED_RATE_MASTER_V1.weeklyBoss[0]!;
  return { start, reset: addDays(start, 7), bosses, discountsLeft: weeklyDiscountsLeft(settings, checks),
    discountedCost: discountedResinCost, standardCost: standardResinCost };
}
