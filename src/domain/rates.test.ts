import { describe, expect, test } from "vitest";
import suppliedCapture from "../test/fixtures/resin-runway-rate-fixtures.json";

import {
  CAPTURED_RATE_MASTER_V1,
  WORLD_LEVEL_MASTER_V1,
  getEliteBossRate,
  mergeRateMasters,
} from "./rates";
import { estimateDomainRuns, estimateEliteBossRuns, estimateWeeklyBossRuns } from "./estimates";

test("copies every supplied non-artifact captured rate row exactly", () => {
  expect(CAPTURED_RATE_MASTER_V1).toEqual(suppliedCapture);
  expect(JSON.stringify(CAPTURED_RATE_MASTER_V1)).not.toContain("Blessing");
});

test("capture-owned rows cannot be overwritten by an external provider", () => {
  const merged = mergeRateMasters(CAPTURED_RATE_MASTER_V1, {
    domainMastery: [{ difficulty: 45, sampleRuns: 1, resinCost: 99, total: { min: 0, max: 0 }, grades: [] }],
    domainForgery: [], eliteBoss: [], weeklyBoss: [], source: "external",
  });
  expect(merged.domainMastery.find((row) => row.difficulty === 45)?.sampleRuns).toBe(2952);
  expect(merged.source).toBe(CAPTURED_RATE_MASTER_V1.source);
});

describe("world-level master", () => {
  test("has explicit entries 0 through 11 and marks 9 through 11 inactive", () => {
    expect(WORLD_LEVEL_MASTER_V1.map((entry) => [entry.worldLevel, entry.active])).toEqual([
      [0, true], [1, true], [2, true], [3, true], [4, true], [5, true],
      [6, true], [7, true], [8, true], [9, false], [10, false], [11, false],
    ]);
  });

  test("does not fall back or extrapolate for inactive levels", () => {
    expect(getEliteBossRate(9)).toEqual({ status: "blocked", blocker: "World Level 9 is inactive; no rate fallback or extrapolation is allowed" });
  });
});

describe("captured-rate estimates", () => {
  test("returns integer expected, best and conservative domain runs with honest bound labels", () => {
    const estimate = estimateDomainRuns([0, 0, 10], CAPTURED_RATE_MASTER_V1.domainMastery[3]!);
    expect(estimate.expected).toMatchObject({ runs: 9, resin: 180, label: "captured sample mean" });
    expect(estimate.best).toMatchObject({ runs: 3, resin: 60, label: "derived per-grade observed maxima; not a joint-run guarantee" });
    expect(estimate.conservative).toMatchObject({ runs: 45, resin: 900, label: "derived per-grade observed minima; not a joint-run guarantee" });
  });

  test("overlaps elite boss material and gem output instead of adding their runs", () => {
    expect(estimateEliteBossRuns({ bossMaterial: 20, gemEquivalent: 60 }, CAPTURED_RATE_MASTER_V1.eliteBoss[8]!)).toMatchObject({
      expected: { runs: 8, resin: 320 },
      best: { runs: 7, resin: 280, label: "derived observed boss-material maximum with mean gem output; not a joint-run guarantee" },
      conservative: { runs: 10, resin: 400, label: "derived observed boss-material minimum with mean gem output; not a joint-run guarantee" },
      limitingOutput: "bossMaterial",
    });
  });

  test("counts all weekly talent drops with Dream Solvent and charges full price after discounts", () => {
    expect(estimateWeeklyBossRuns({ weeklyMaterial: 9, gemEquivalent: 0 }, CAPTURED_RATE_MASTER_V1.weeklyBoss[7]!, 3)).toMatchObject({
      expected: { runs: 4, resin: 150 },
      assumption: expect.stringContaining("Dream Solvent"),
      discountedClaimsUsed: 3,
      best: { runs: 3, resin: 90 },
      conservative: { runs: 5, resin: 210 },
    });
  });

  test("still farms enough weekly runs for gems when the talent drops finish first", () => {
    const estimate = estimateWeeklyBossRuns({ weeklyMaterial: 5, gemEquivalent: 40 }, CAPTURED_RATE_MASTER_V1.weeklyBoss[7]!, 0);
    expect(estimate.expected).toMatchObject({ runs: 4, resin: 240 });
  });

  test("marks weekly bounds explicitly unavailable when the capture has null bounds", () => {
    expect(estimateWeeklyBossRuns({ weeklyMaterial: 1, gemEquivalent: 0 }, CAPTURED_RATE_MASTER_V1.weeklyBoss[0]!, 3)).toMatchObject({
      best: { status: "unavailable", label: "captured weekly-material maximum unavailable" },
      conservative: { status: "unavailable", label: "captured weekly-material minimum unavailable" },
    });
  });
});
