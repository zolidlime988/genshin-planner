import type { RateSet } from "../../domain/rate-sets";
import type { WeeklyOverview } from "../../shared/api";
import type { EliteSampleSummary } from "../../shared/scheduler";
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
  bossByDrop: ReadonlyMap<string, string>, weekly: WeeklyOverview,
  elite: readonly EliteHistory[], names: ReadonlyMap<string, string>): RateSet {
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
  const capturedAt = [claims[0]?.lastDay ?? "", elite[0]?.lastDay ?? ""].sort()[1]!;
  return {
    version: "personal", source: "My recorded drops", capturedAt, immutable: false,
    rows: [...elite.map(row => eliteRate(row, names)), ...Array.from(groups, ([key, group]) => ({
      family: "weeklyBoss", key, payload: JSON.stringify({
        name: group.name, bossLevel: group.bossLevel, sampleRuns: group.count, resinCost: group.resin / group.count,
        weeklyMaterial: { mean: group.quantity / group.count, min: group.min, max: group.max },
        evidence: { kind: "Personal", source: "My claims", url: "/weekly-bosses",
          confidence: "Self-reported", reviewedOn: group.lastDay },
      }),
    }))],
  };
}

// The receipt is the only source of observations. Undo removes both the
// personal observation and its optional contribution in the same transaction.
// Aggregate gem families before joining runs, so split drops never add runs.
const counts = `
  COALESCE(SUM(json_array_length(task, '$.eliteDrops.boss')), 0) AS runs,
  COALESCE(SUM((SELECT COUNT(*) FROM json_each(task, '$.eliteDrops.boss') WHERE value = 3)), 0) AS threes,
  COALESCE(SUM((SELECT COUNT(*) FROM json_each(task, '$.eliteDrops.boss') WHERE value = 4)), 0) AS fours,
  COALESCE(SUM(CASE WHEN json_array_length(task, '$.eliteDrops.gems') > 0
    THEN json_extract(task, '$.runs') ELSE 0 END), 0) AS gemRuns,
  ${["slivers", "fragments", "chunks", "gemstones"].map((key, tier) =>
    `COALESCE(SUM((SELECT SUM(json_extract(value, '$.amounts[${tier}]')) FROM json_each(task, '$.eliteDrops.gems'))), 0) AS ${key}`).join(", ")}`;
const recorded = `json_extract(task, '$.kind') = 'eliteBoss' AND json_extract(task, '$.checked') = 1
  AND json_array_length(task, '$.eliteDrops.boss') = json_extract(task, '$.runs')`;

// Queried only on the community view. Never return receipts, dates or account identifiers.
export async function sharedEliteSamples(db: D1Database): Promise<EliteSampleSummary> {
  const summary = await db.prepare(`SELECT ${counts} FROM daily_task_checks
    WHERE json_extract(task, '$.eliteDrops.share') = 1 AND json_extract(task, '$.elite.worldLevel') = 9
    AND ${recorded}`).first<EliteSampleSummary>();
  if (!summary) throw new Error("Elite boss totals unavailable");
  return summary;
}

type EliteHistory = EliteSampleSummary & {
  sourceId: string; bossMaterialId: string; worldLevel: number; lastDay: string;
  quantity: number; minimum: number; maximum: number; resin: number;
};
export async function recordedElite(db: D1Database, userId: string, day: string) {
  const result = await db.prepare(`SELECT json_extract(task, '$.sourceId') AS sourceId,
    json_extract(task, '$.elite.bossMaterialId') AS bossMaterialId, json_extract(task, '$.elite.worldLevel') AS worldLevel,
    MAX(game_day) AS lastDay, SUM(json_extract(task, '$.resin')) AS resin,
    SUM((SELECT SUM(value) FROM json_each(task, '$.eliteDrops.boss'))) AS quantity,
    MIN((SELECT MIN(value) FROM json_each(task, '$.eliteDrops.boss'))) AS minimum,
    MAX((SELECT MAX(value) FROM json_each(task, '$.eliteDrops.boss'))) AS maximum, ${counts}
    FROM daily_task_checks WHERE user_id = ? AND game_day <= ? AND ${recorded}
    GROUP BY sourceId, bossMaterialId, worldLevel ORDER BY lastDay DESC, sourceId, worldLevel`)
    .bind(userId, day).all<EliteHistory>();
  return result.results;
}

function eliteRate(row: EliteHistory, names: ReadonlyMap<string, string>) {
  const { sourceId, worldLevel, bossMaterialId, runs, gemRuns, threes, fours } = row;
  const gems = [row.slivers, row.fragments, row.chunks, row.gemstones];
  return {
    family: "eliteBoss", key: JSON.stringify([sourceId, bossMaterialId, worldLevel]), payload: JSON.stringify({
      name: names.get(bossMaterialId) ?? bossMaterialId, worldLevel, sampleRuns: runs, resinCost: row.resin / runs,
      bossMaterial: { mean: row.quantity / runs, min: row.minimum, max: row.maximum },
      threes, fours, gemRuns,
      ...(gemRuns && { gems: gems.map(n => n / gemRuns),
        gemEquivalentMean: gems.reduce((sum, n, i) => sum + n * 3 ** i, 0) / gemRuns }),
      evidence: { kind: "Personal", source: "My elite boss runs", url: "/", confidence: "Self-reported", reviewedOn: row.lastDay },
    }),
  };
}
