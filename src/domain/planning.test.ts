import { describe, expect, test } from "vitest";

import { EXP_LEY_LINE_YIELDS_V1, MORA_LEY_LINE_YIELDS_V1, estimateLeyLineRuns } from "./ley-lines";
import { buildNonResinChecklist, orderQueue, resetQueueOrder } from "./planning";

describe("fixed Ley Line masters", () => {
  test("versions Mora and EXP yields separately", () => {
    expect(MORA_LEY_LINE_YIELDS_V1.version).toBe("mora-v1");
    expect(EXP_LEY_LINE_YIELDS_V1.version).toBe("character-exp-v1");
    expect(MORA_LEY_LINE_YIELDS_V1.byWorldLevel[8]).toEqual({ min: 60_000, max: 60_000 });
    expect(EXP_LEY_LINE_YIELDS_V1.byWorldLevel[8]).toEqual({ min: 110_000, max: 135_000 });
  });

  test("returns integer fixed-yield runs and resin without claiming captured bounds", () => {
    expect(estimateLeyLineRuns("mora", 1_000_000, 8)).toEqual({
      expected: { runs: 17, resin: 340, label: "fixed Ley Line yield" },
      best: { runs: 17, resin: 340, label: "fixed Ley Line maximum" },
      conservative: { runs: 17, resin: 340, label: "fixed Ley Line minimum" },
    });
  });
});

describe("queue ordering", () => {
  const queue = [
    { id: "a", priority: "Next", expectedResin: 40 },
    { id: "b", priority: "Must", expectedResin: 80 },
    { id: "c", priority: "Must", expectedResin: 20 },
    { id: "d", priority: "Later", expectedResin: 10 },
    { id: "e", priority: "Must", expectedResin: 20 },
  ] as const;

  test("orders Must then Next then Later, then least resin, with stable ties", () => {
    expect(orderQueue(queue, { mode: "automatic" }).map((item) => item.id)).toEqual(["c", "e", "b", "a", "d"]);
  });

  test("manual order is retained until reset restores automatic order", () => {
    expect(orderQueue(queue, { mode: "manual", ids: ["d", "a", "e", "b", "c"] }).map((item) => item.id)).toEqual(["d", "a", "e", "b", "c"]);
    expect(resetQueueOrder(queue).map((item) => item.id)).toEqual(["c", "e", "b", "a", "d"]);
  });
});

test("reports non-resin deficits as actionable blockers instead of resin", () => {
  expect(buildNonResinChecklist({ crown: 2, localSpecialty: 12 }, { crown: 1, localSpecialty: 12 })).toEqual([
    { item: "crown", missing: 1, blocker: true, action: "Obtain 1 crown outside resin farming" },
  ]);
});
