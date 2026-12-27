import { describe, expect, test } from "vitest";

import { buildEstimatesView, estimateBootstrapInputSchema, estimatesViewSchema, type EstimateBootstrapInput, type MaterialSource } from "./index";

const mappings = {
  characterXp: "character-xp", mora: "mora", gem: "shivada", bossMaterial: "boss-drop",
  localSpecialty: "qingxin", enemyDrop: "nectar", talentBook: "prosperity", talentEnemyDrop: "nectar",
  weeklyMaterial: "hellfire", crown: "crown",
} as const;

const sources: MaterialSource[] = [
  { kind: "experienceLey", materialId: "character-xp" },
  { kind: "moraLey", materialId: "mora" },
  { kind: "eliteBoss", sourceId: "coral-defender", bossMaterialId: "boss-drop", gemMaterialId: "shivada" },
  { kind: "mastery", materialId: "prosperity", difficulty: 45, weekdays: [1, 4] },
  { kind: "weeklyBoss", sourceId: "signora", weeklyMaterialId: "hellfire", adventureRank: 55 },
  { kind: "nonResin", materialId: "qingxin" },
  { kind: "nonResin", materialId: "nectar" },
  { kind: "nonResin", materialId: "crown" },
];

const baseInput = (): EstimateBootstrapInput => ({
  asOf: "2026-08-10T04:00:00+07:00",
  settings: { worldLevel: 8, adventureRank: 55, serverRegion: "Asia", serverTimeZone: "Asia/Bangkok", resinPerDay: 180, resinCap: 200, weeklyDiscountedClaims: 3, remainingDiscountedClaims: 3 },
  queue: { mode: "automatic" },
  inventory: {},
  plans: [
    { id: "shenhe", characterId: "shenhe", priority: "Must", orderIndex: 0, current: { level: 80, ascension: 5, talents: [8, 8, 8] }, target: { level: 90, ascension: 6, talents: [9, 9, 9] } },
    { id: "zhongli", characterId: "zhongli", priority: "Next", orderIndex: 1, current: { level: 80, ascension: 5, talents: [8, 8, 8] }, target: { level: 80, ascension: 5, talents: [9, 8, 8] } },
    { id: "fischl", characterId: "fischl", priority: "Later", orderIndex: 2, current: { level: 80, ascension: 5, talents: [8, 8, 8] }, target: { level: 80, ascension: 5, talents: [9, 8, 8] } },
  ],
  characterRequirements: [
    { characterId: "shenhe", releaseState: "released", mappings },
    { characterId: "zhongli", releaseState: "released", mappings },
    { characterId: "fischl", releaseState: "released", mappings },
  ],
  weaponRequirements: [],
  sources: [...sources],
});

describe("validated estimation DTOs", () => {
  test("accept normalized persisted Shenhe, Zhongli and Fischl records and validates the output", () => {
    const input = estimateBootstrapInputSchema.parse(baseInput());
    expect(input.plans.map((plan) => plan.characterId)).toEqual(["shenhe", "zhongli", "fischl"]);
    expect(estimatesViewSchema.safeParse(buildEstimatesView(input)).success).toBe(true);
  });
});

test("calculates exact Shenhe current-to-target character and talent material deltas", () => {
  const result = buildEstimatesView(baseInput());
  const shenhe = result.plans.find((plan) => plan.id === "shenhe")!;
  expect(shenhe.requirements).toMatchObject({
    "character-xp": [3_423_125], mora: [2_154_625], shivada: [0, 0, 0, 6],
    "boss-drop": [20], qingxin: [60], nectar: [0, 0, 51], prosperity: [0, 0, 36], hellfire: [6], crown: [0],
  });
});

test("allocates shared inventory sequentially in ordered Shenhe, Zhongli, Fischl plans", () => {
  const input = baseInput();
  input.inventory = { prosperity: [0, 0, 48] };
  const result = buildEstimatesView(input);
  expect(result.queue.ids).toEqual(["shenhe", "zhongli", "fischl"]);
  expect(result.plans.map((plan) => plan.allocation.missing.prosperity)).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 12]]);
});

test("calculates owned and planned weapon deltas from their exact current and target points", () => {
  const input = baseInput();
  input.plans = [{ ...input.plans[0]!, weapon: { owned: { weaponId: "favonius-lance", rarity: 4, currentLevel: 40, currentAscension: 2, targetLevel: 80, targetAscension: 5 }, planned: { weaponId: "calamity-queller", rarity: 5, currentLevel: 1, currentAscension: 0, targetLevel: 90, targetAscension: 6 } } }];
  input.weaponRequirements = [
    { weaponId: "favonius-lance", mappings: { weaponXp: "weapon-xp", mora: "mora", domainMaterial: "aerosiderite", eliteMaterial: "bone", enemyDrop: "arrow" } },
    { weaponId: "calamity-queller", mappings: { weaponXp: "weapon-xp", mora: "mora", domainMaterial: "mist", eliteMaterial: "statuette", enemyDrop: "nectar" } },
  ];
  input.sources.push({ kind: "forgery", materialId: "aerosiderite", difficulty: 40, weekdays: [3, 6] }, { kind: "forgery", materialId: "mist", difficulty: 40, weekdays: [2, 5] }, { kind: "nonResin", materialId: "weapon-xp" }, { kind: "nonResin", materialId: "bone" }, { kind: "nonResin", materialId: "arrow" }, { kind: "nonResin", materialId: "statuette" });
  const requirements = buildEstimatesView(input).plans[0]!.requirements;
  expect(requirements.aerosiderite).toEqual([0, 6, 9, 0]);
  expect(requirements.mist).toEqual([5, 14, 14, 6]);
  expect(requirements["weapon-xp"]).toEqual([12_134_500]);
});

test("blocks missing canonical requirements without inventing resin", () => {
  const input = baseInput();
  input.characterRequirements = input.characterRequirements.filter((row) => row.characterId !== "zhongli");
  const zhongli = buildEstimatesView(input).plans.find((plan) => plan.id === "zhongli")!;
  expect(zhongli.blockers).toContain("missing-canonical-requirements: character zhongli");
  expect(zhongli.resin).toEqual({ expected: 0, best: 0, conservative: 0 });
});

test("does not block a zero-delta wishlist plan that needs no canonical requirements", () => {
  const input = baseInput();
  input.plans = [{ id: "wishlist", characterId: "future", priority: "Later", orderIndex: 0, current: { level: 1, ascension: 0, talents: [1, 1, 1] }, target: { level: 1, ascension: 0, talents: [1, 1, 1] } }];
  input.characterRequirements = [];

  const wishlist = buildEstimatesView(input).plans[0]!;
  expect(wishlist.blockers).toEqual([]);
  expect(wishlist.resin).toEqual({ expected: 0, best: 0, conservative: 0 });
});

test("calculates Cryo Traveler's rotating talent-book families from the selected element profile", () => {
  const input = baseInput();
  input.plans = [{
    id: "traveler-cryo", characterId: "10000005_CRYO", priority: "Must", orderIndex: 0,
    current: { level: 90, ascension: 6, talents: [1, 4, 3] },
    target: { level: 90, ascension: 6, talents: [1, 10, 10] },
  }];
  input.characterRequirements = [{
    characterId: "10000005_CRYO",
    releaseState: "released",
    mappings: {
      characterXp: "character-xp", mora: "mora", gem: "104101", localSpecialty: "100024",
      enemyDrop: "112005", talentBook: "104365", talentEnemyDrop: "112149",
      weeklyMaterial: "113075", crown: "crown",
      talentBookSchedule: [
        { targetLevel: 2, materialId: "104365", grade: 0 },
        { targetLevel: 3, materialId: "104368", grade: 1 },
        { targetLevel: 4, materialId: "104371", grade: 1 },
        { targetLevel: 5, materialId: "104365", grade: 1 },
        { targetLevel: 6, materialId: "104368", grade: 1 },
        { targetLevel: 7, materialId: "104371", grade: 2 },
        { targetLevel: 8, materialId: "104365", grade: 2 },
        { targetLevel: 9, materialId: "104368", grade: 2 },
        { targetLevel: 10, materialId: "104371", grade: 2 },
      ],
    },
  }] as unknown as EstimateBootstrapInput["characterRequirements"];
  input.sources = [
    { kind: "moraLey", materialId: "mora" },
    { kind: "mastery", materialId: "104365", difficulty: 45, weekdays: [1, 4] },
    { kind: "mastery", materialId: "104368", difficulty: 45, weekdays: [2, 5] },
    { kind: "mastery", materialId: "104371", difficulty: 45, weekdays: [3, 6] },
    { kind: "weeklyBoss", sourceId: "113075", weeklyMaterialId: "113075", adventureRank: 55 },
    { kind: "nonResin", materialId: "112149" },
    { kind: "nonResin", materialId: "crown" },
  ];

  const traveler = buildEstimatesView(input).plans[0]!;
  expect(traveler.requirements).toMatchObject({
    "104365": [0, 12, 12],
    "104368": [0, 18, 24],
    "104371": [0, 4, 40],
    "112149": [0, 34, 62],
    "113075": [12],
    crown: [2],
  });
  expect(traveler.blockers).not.toContain("missing-canonical-requirements: character 10000005_CRYO");
});

test("fails prerelease requirements closed when reconstructed aggregates mismatch", () => {
  const input = baseInput();
  input.characterRequirements[0] = { ...input.characterRequirements[0]!, releaseState: "prerelease", prerelease: { aggregate: { mora: 101 }, levels: [{ mora: 100 }] } };
  const shenhe = buildEstimatesView(input).plans[0]!;
  expect(shenhe.blockers[0]).toMatch(/^prerelease-unverified:/);
  expect(shenhe.resin.expected).toBe(0);
});

test("schedules verified activities when another material has no verified source", () => {
  const input = baseInput();
  input.plans = input.plans.slice(0, 1);
  const complete = buildEstimatesView(input).plans[0]!;
  input.sources = input.sources.filter((source) => source.kind !== "mastery");

  const partial = buildEstimatesView(input);
  const plan = partial.plans[0]!;
  expect(plan.allocation.missing.prosperity).toEqual([0, 0, 36]);
  expect(plan.blockers).toContain("missing-canonical-source: material prosperity");
  expect(plan.blockers).not.toContain("Increase the daily Resin budget to forecast this plan.");
  expect(plan.resin.expected).toBeGreaterThan(0);
  expect(plan.resin.expected).toBeLessThan(complete.resin.expected);
  expect(plan.canStartDate).toBe(partial.today.day);
  expect(plan.completionDate).toBe("");
  expect(partial.totals.completionDate).toBe("");
  expect(partial.totals.resin).toEqual(plan.resin);
  expect(partial.today.tasks).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "weeklyBoss" })]));
  expect(partial.today.tasks.some((task) => task.kind === "mastery")).toBe(false);
});

test.each([
  { weeklyDiscountedClaims: 3, cost: 30 },
  { weeklyDiscountedClaims: 0, cost: 60 },
])("forecasts five missing weekly drops over three resets at $cost Resin per claim", ({ weeklyDiscountedClaims, cost }) => {
  const input = baseInput();
  input.asOf = "2026-12-27T12:00:00+07:00";
  input.settings = { ...input.settings, adventureRank: 60, weeklyDiscountedClaims, remainingDiscountedClaims: 0 };
  input.plans = [{
    id: "anastasya", characterId: "anastasya", priority: "Next", orderIndex: 0,
    current: { level: 90, ascension: 6, talents: [1, 9, 8] },
    target: { level: 90, ascension: 6, talents: [1, 10, 10] },
  }];
  input.characterRequirements = [{
    characterId: "anastasya", releaseState: "released", mappings: { ...mappings, weeklyMaterial: "113095" },
  }];
  input.sources = [{ kind: "weeklyBoss", sourceId: "monster:29170101", weeklyMaterialId: "113095", adventureRank: 55 }];
  input.inventory = { "113095": [1], mora: [1_850_000], nectar: [0, 0, 33], prosperity: [0, 0, 44], crown: [2] };
  input.checks = [{
    id: "claimed", planId: "anastasya", day: "2026-12-26", kind: "weeklyBoss", materialId: "113095",
    sourceId: "Matrix of Eternally Transcendent Algorithms", runs: 1, resin: 60, discounts: 0, checked: true,
  }];

  const result = buildEstimatesView(input);
  expect(result.today.tasks).toEqual([]);
  expect(result.plans[0]).toMatchObject({
    allocation: { missing: { "113095": [5] } },
    resin: { expected: 3 * cost, best: 2 * cost, conservative: 3 * cost },
    canStartDate: "2026-12-28", completionDate: "2027-01-11", blockers: [],
  });
  expect(result.totals.completionDate).toBe("2027-01-11");

  // Only verified materials from this boss can offset the shortfall. Repeated
  // source metadata and inventory from another boss must not inflate coverage.
  const sibling = { kind: "weeklyBoss" as const, sourceId: "113094", weeklyMaterialId: "113094", adventureRank: 55 };
  input.sources.push(sibling, sibling, { ...sibling, sourceId: "monster:29170101", weeklyMaterialId: "113096" }, ...sources);
  input.inventory = { ...input.inventory, hellfire: [99], "113094": [2], "113096": [1] };
  const partial = buildEstimatesView(input);
  expect(partial.plans[0]).toMatchObject({
    allocation: { missing: { "113095": [2] } },
    weeklyConversions: [{ from: "113094", to: "113095", quantity: 2 }, { from: "113096", to: "113095", quantity: 1 }],
    resin: { expected: cost, best: cost, conservative: cost }, completionDate: "2026-12-28",
  });
  input.inventory["113096"] = [3];
  input.checks = [];
  const covered = buildEstimatesView(input);
  expect(covered.plans[0]?.allocation.missing["113095"]).toEqual([0]);
  expect(covered.totals.resin).toEqual({ expected: 0, best: 0, conservative: 0 });
  expect(covered.today.tasks).toEqual([]);
  expect(input.inventory["113095"]).toEqual([1]);
});

test("adds boss-type Resin estimates without scheduling unnamed boss runs or assigning weekly discounts", () => {
  const input = baseInput();
  input.plans = input.plans.slice(0, 1);
  input.settings.adventureRank = 60;
  input.sources = input.sources.filter((source) => source.kind !== "eliteBoss" && source.kind !== "weeklyBoss");
  input.sources.push({ kind: "eliteBoss", sourceId: "known-gem-boss", bossMaterialId: "other-drop", gemMaterialId: "shivada" });
  const result = buildEstimatesView(input);
  const plan = result.plans[0]!;
  const supplied = buildEstimatesView({ ...input, inventory: { "boss-drop": [20], hellfire: [6] } });
  expect(plan.materials).toEqual(expect.arrayContaining([
    expect.objectContaining({ materialId: "boss-drop", kind: "eliteBoss", estimate: expect.objectContaining({ expected: expect.objectContaining({ runs: 8, resin: 320 }) }) }),
    expect.objectContaining({ materialId: "hellfire", kind: "weeklyBoss", estimate: expect.objectContaining({ expected: expect.objectContaining({ runs: 3, resin: 180 }) }) }),
  ]));
  expect(plan.resin.expected - supplied.plans[0]!.resin.expected).toBe(320 + 180);
  expect(plan.blockers).toEqual(expect.arrayContaining(["boss-schedule-pending: eliteBoss boss-drop", "boss-schedule-pending: weeklyBoss hellfire"]));
  expect(plan.blockers.some((blocker) => blocker.startsWith("missing-canonical-source"))).toBe(false);
  expect(plan.completionDate).toBe("");
  expect(result.today.tasks).toEqual(supplied.today.tasks);
  expect(supplied.plans[0]!.blockers.some((blocker) => blocker.startsWith("boss-schedule-pending"))).toBe(false);
});

test("uses the challenge level for 18 weekly drops, including pending sources and locked tiers", () => {
  const input = baseInput();
  input.settings = { ...input.settings, adventureRank: 60, worldLevel: 9 };
  input.plans = [{ ...input.plans[0]!,
    current: { level: 90, ascension: 6, talents: [6, 6, 6] },
    target: { level: 90, ascension: 6, talents: [10, 10, 10] },
  }];
  input.inventory = { mora: [10_000_000], nectar: [999, 999, 999], prosperity: [999, 999, 999], crown: [3] };
  // A stale AR 55 tag on an old provider snapshot must not override the selected domain level.
  const domain = buildEstimatesView(input);
  expect(domain.plans[0]).toMatchObject({ resin: { expected: 270, best: 180, conservative: 270 },
    completionDate: "2026-10-05", blockers: [] });
  input.settings.weeklyDomainLevels = { signora: 80 };
  expect(buildEstimatesView(input).plans[0]?.resin.expected).toBe(12 * 30);
  input.sources = [{ kind: "weeklyBoss", sourceId: "monster:29020101", weeklyMaterialId: "hellfire" }];
  expect(buildEstimatesView(input).plans[0]).toMatchObject({ resin: { expected: 240 }, completionDate: "2026-09-28" });
  input.sources = [];
  expect(buildEstimatesView(input).plans[0]).toMatchObject({ resin: { expected: 9 * 60 },
    completionDate: "", blockers: ["boss-schedule-pending: weeklyBoss hellfire"] });
  input.settings.adventureRank = 39;
  input.sources = sources;
  const locked = buildEstimatesView(input);
  expect(locked.plans[0]?.blockers[0]).toContain("rates-not-configured: weekly boss");
  expect(locked.today.tasks).toEqual([]);
});

test("returns rates-not-configured and no resin fallback at World Level 10", () => {
  const input = baseInput();
  input.settings.worldLevel = 10;
  const shenhe = buildEstimatesView(input).plans[0]!;
  expect(shenhe.blockers).toContain("rates-not-configured: World Level 10 is inactive; no rate fallback or extrapolation is allowed");
  expect(shenhe.resin.expected).toBe(0);
});

test("produces captured estimates, non-resin blockers, and overlapping dates and totals", () => {
  const input = baseInput();
  input.queue = { mode: "manual", ids: ["zhongli", "shenhe", "fischl"] };
  input.plans[0] = { ...input.plans[0]!, target: { ...input.plans[0]!.target, talents: [10, 9, 9] } };
  input.inventory = { qingxin: [60], nectar: [0, 0, 75], crown: [0] };
  const result = buildEstimatesView(input);
  expect(result.queue.ids).toEqual(["zhongli", "shenhe", "fischl"]);
  expect(result.plans[0]!.canStartDate <= result.plans[0]!.completionDate).toBe(true);
  expect(result.plans[1]!.canStartDate < result.plans[0]!.completionDate).toBe(true);
  expect(result.plans[1]!.materials.some((material) => material.kind === "eliteBoss" && (material.estimate?.expected.runs ?? 0) > 0)).toBe(true);
  expect(result.plans[1]!.blockers).toContain("Obtain 1 crown outside resin farming");
  expect(result.totals.resin.expected).toBe(result.plans.reduce((sum, plan) => sum + plan.resin.expected, 0));
  expect(result.totals.completionDate).toBe(result.plans.map((p) => p.completionDate).sort().at(-1));
});

test("selects the character's needed elite boss when multiple bosses share an elemental gem", () => {
  const input = baseInput();
  input.sources.unshift({ kind: "eliteBoss", sourceId: "wrong-boss", bossMaterialId: "other-boss-drop", gemMaterialId: "shivada" });

  const shenhe = buildEstimatesView(input).plans.find((plan) => plan.id === "shenhe")!;
  const eliteRows = shenhe.materials.filter((material) => material.kind === "eliteBoss");
  expect(eliteRows).toHaveLength(1);
  expect(eliteRows[0]?.materialId).toBe("coral-defender");
});
test.each([
  { boss: "Childe", drops: ["113013", "113014"] },
  { boss: "Matrix of Eternally Transcendent Algorithms", drops: ["113095", "113096"] },
])("maps different drops from $boss to one weekly claim", ({ boss, drops }) => {
  const input = baseInput();
  input.plans = input.plans.slice(0, 2).map((p) => ({ ...p, current: { level: 80, ascension: 6, talents: [6, 6, 6] },
    target: { level: 80, ascension: 6, talents: [7, 6, 6] } }));
  input.characterRequirements = input.plans.map((p, index) => ({
    characterId: p.characterId, releaseState: "released", mappings: { ...mappings, weeklyMaterial: drops[index]! },
  }));
  input.sources = [...sources, ...drops.map((drop) => ({ kind: "weeklyBoss" as const, sourceId: drop, weeklyMaterialId: drop, adventureRank: 55 }))];
  const result = buildEstimatesView(input);
  const weekly = result.today.tasks.filter((task) => task.kind === "weeklyBoss");
  expect(weekly).toMatchObject([{ sourceId: boss, planId: "shenhe" }]);
  expect(result.plans[1]!.completionDate >= "2026-08-17").toBe(true);
});

test("ignores duplicate boss metadata", () => {
  const normal = baseInput();
  const duplicated = { ...normal, sources: [...normal.sources, sources.find((r) => r.kind === "eliteBoss")!] };
  expect(buildEstimatesView(duplicated)).toEqual(buildEstimatesView(normal));
});
