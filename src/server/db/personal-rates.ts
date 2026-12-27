import type { RateSet } from "../../domain/rate-sets";
import type { WeeklyOverview } from "../../shared/api";
import { weeklySource } from "../providers/weekly-sources";

// Count each recorded claim once, even if the player entered several different drops.
// A missing record is unknown, never a zero. An undo deletes the receipt.
export async function recordedClaims(db: D1Database, userId: string, through: string) {
  const result = await db.prepare(`
    WITH receipts AS (
      SELECT json_extract(task, '$.sourceId') AS sourceId, json_extract(task, '$.materialId') AS materialId,
        json_extract(task, '$.bossLevel') AS bossLevel, game_day AS day, json_extract(task, '$.resin') AS resin,
        (SELECT SUM(json_extract(value, '$.quantity')) FROM json_each(task, '$.drops')) AS quantity
      FROM daily_task_checks WHERE user_id = ? AND game_day <= ?
        AND json_extract(task, '$.kind') = 'weeklyBoss' AND json_extract(task, '$.checked') = 1
        AND json_array_length(task, '$.drops') > 0
    )
    SELECT sourceId, materialId, bossLevel, MAX(day) AS lastDay, COUNT(*) AS runs,
      SUM(resin) AS resin, SUM(quantity) AS quantity, MIN(quantity) AS minimum, MAX(quantity) AS maximum
    FROM receipts GROUP BY sourceId, materialId, bossLevel ORDER BY lastDay DESC, sourceId, bossLevel`)
    .bind(userId, through).all<{
      sourceId: string; materialId: string; bossLevel: number | null; lastDay: string;
      runs: number; resin: number; quantity: number; minimum: number; maximum: number;
    }>();
  return result.results;
}

export function personalRateSet(claims: Awaited<ReturnType<typeof recordedClaims>>,
  bossByDrop: ReadonlyMap<string, string>, weekly: WeeklyOverview): RateSet {
  const groups = new Map<string, { name: string; bossLevel: number | null; lastDay: string;
    count: number; quantity: number; resin: number; min: number; max: number }>();
  for (const claim of claims) {
    const { materialId, bossLevel, quantity, minimum, maximum } = claim;
    const id = bossByDrop.get(materialId) ?? weeklySource(claim.sourceId, materialId);
    const key = JSON.stringify([id, bossLevel]);
    const group = groups.get(key) ?? {
      name: weekly.bosses.find(boss => boss.sourceId === id)?.name ?? id, bossLevel, lastDay: claim.lastDay,
      count: 0, quantity: 0, resin: 0, min: minimum, max: maximum,
    };
    group.count += claim.runs;
    group.quantity += quantity;
    group.resin += claim.resin;
    group.min = Math.min(group.min, minimum);
    group.max = Math.max(group.max, maximum);
    groups.set(key, group);
  }
  return {
    version: "personal", source: "My recorded drops", capturedAt: claims[0]?.lastDay ?? "", immutable: false,
    rows: Array.from(groups, ([key, group]) => ({
      family: "weeklyBoss", key, payload: JSON.stringify({
        name: group.name, bossLevel: group.bossLevel, sampleRuns: group.count, resinCost: group.resin / group.count,
        weeklyMaterial: { mean: group.quantity / group.count, min: group.min, max: group.max },
        evidence: { kind: "Personal", source: "My claims", url: "/weekly-bosses",
          confidence: "Self-reported", reviewedOn: group.lastDay },
      }),
    })),
  };
}
