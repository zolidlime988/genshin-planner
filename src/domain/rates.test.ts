import { describe, expect, test } from "vitest";
import suppliedCapture from "../test/fixtures/resin-runway-rate-fixtures.json";
import v2 from "../test/fixtures/resin-runway-rate-v2.json";

import {
  CAPTURED_RATE_MASTER_V1,
  DROP_RATE_MASTER_V2,
  WORLD_LEVEL_MASTER_V2,
  getWeeklyBossRate,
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
  test("has explicit entries 0 through 11 and keeps 10 and 11 inactive", () => {
    expect(WORLD_LEVEL_MASTER_V2.map((entry) => [entry.worldLevel, entry.active])).toEqual([
      [0, true], [1, true], [2, true], [3, true], [4, true], [5, true],
      [6, true], [7, true], [8, true], [9, true], [10, false], [11, false],
    ]);
  });

  test("does not fall back or extrapolate for inactive levels", () => {
    expect(getEliteBossRate(10)).toEqual({ status: "blocked", blocker: "World Level 10 is inactive; no rate fallback or extrapolation is allowed" });
  });
});

describe("Drop Rate Master V2", () => {
  test("preserves observed data and uses the WL9 counts without rounding the mean", () => {
    for (const family of ["domainMastery", "domainForgery", "eliteBoss"] as const) {
      suppliedCapture[family].forEach((row, index) => expect(DROP_RATE_MASTER_V2[family][index]).toMatchObject(row));
    }
    const { runs, drops, gems } = v2.wl9;
    const rate = DROP_RATE_MASTER_V2.eliteBoss.at(-1)!;
    expect(getEliteBossRate(9)).toMatchObject({ status: "active", rate: {
      sampleRuns: runs, gems: gems.map(count => count / runs), gemEquivalentMean: 1039 / runs,
      bossMaterial: { mean: (drops[3] * 3 + drops[4] * 4) / runs, min: 3, max: 4 },
      evidence: { kind: "Observed", confidence: "Limited" },
    } });
    expect(estimateEliteBossRuns({ bossMaterial: 46, gemEquivalent: 0 }, rate)).toMatchObject({
      expected: { runs: 15, resin: 600 }, best: { runs: 12 }, conservative: { runs: 16 },
    });
    expect(estimateEliteBossRuns({ bossMaterial: 387, gemEquivalent: 1039 }, rate).expected.runs).toBe(126);
    expect(estimateEliteBossRuns({ bossMaterial: 387, gemEquivalent: 1040 }, rate).expected.runs).toBe(127);
  });

  test.each(v2.trounce)("unlocks Lv. $level at AR $ar", ({ ar, level, mean, min, max }) => {
    expect(getWeeklyBossRate("Childe", { adventureRank: ar, worldLevel: 8 })).toMatchObject({
      kind: "trounce", bossLevel: level, weeklyMaterial: { mean, min, max }, sampleRuns: null,
      evidence: { kind: "Reference" },
    });
  });
  test.each(v2.andrius)("selects the wolf at WL $wl independently of AR and domain overrides", ({ wl, level, mean }) => {
    expect(getWeeklyBossRate("Wolf of the North", { worldLevel: wl, adventureRank: 60,
      weeklyDomainLevels: { "Wolf of the North": 70 } })).toMatchObject({
      kind: "andrius", bossLevel: level, weeklyMaterial: { mean }, sampleRuns: null,
    });
  });
  test("ignores locked overrides, scopes unlocked ones to the selected boss and blocks missing tiers", () => {
    const settings = { worldLevel: 9, adventureRank: 60, weeklyDomainLevels: { Childe: 80 } };
    expect(getWeeklyBossRate("Childe", settings)?.bossLevel).toBe(80);
    expect(getWeeklyBossRate("Azhdaha", settings)?.bossLevel).toBe(90);
    expect(getWeeklyBossRate("Childe", { ...settings, adventureRank: 44 })?.bossLevel).toBe(70);
    expect(getWeeklyBossRate("Childe", { ...settings, adventureRank: 39 })).toBeUndefined();
    for (const worldLevel of [4, 10, 11]) {
      expect(getWeeklyBossRate("Wolf of the North", { ...settings, worldLevel })).toBeUndefined();
    }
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
