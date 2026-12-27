import type { BootstrapResponse } from "../shared/api";
import { CAPTURED_RATE_MASTER_V1, DROP_RATE_MASTER_V2 } from "./rates";

export type RateSet = BootstrapResponse["capturedRates"][number];

function serialize(master: typeof CAPTURED_RATE_MASTER_V1 | typeof DROP_RATE_MASTER_V2): RateSet["rows"] {
  return (["domainMastery", "domainForgery", "eliteBoss", "weeklyBoss"] as const).flatMap(family =>
    master[family].map(row => {
      const key = "bossLevel" in row ? row.bossLevel : "difficulty" in row ? row.difficulty
        : "worldLevel" in row ? row.worldLevel : row.adventureRank;
      return { family, key: String(key), payload: JSON.stringify(row) };
    }));
}

// Both the API and the optional D1 export use the estimator's own snapshots.
export const rateSets: readonly RateSet[] = [
  {
    version: DROP_RATE_MASTER_V2.version, source: "Drop Rate Master V2", immutable: true,
    capturedAt: `${DROP_RATE_MASTER_V2.reviewedOn}T00:00:00.000Z`, rows: serialize(DROP_RATE_MASTER_V2),
  },
  {
    version: "v1", source: "Data Gathering Discord supplied capture", immutable: true,
    capturedAt: "2026-08-13T00:00:00.000Z", rows: serialize(CAPTURED_RATE_MASTER_V1),
  },
];
