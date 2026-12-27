export type GradeRate = Readonly<{ grade: number; mean: number; min: number; max: number }>;
export type DomainRate = Readonly<{ difficulty: number; sampleRuns: number; resinCost: number; total: Readonly<{ min: number; max: number }>; grades: readonly GradeRate[] }>;
export type EliteBossRate = Readonly<{ worldLevel: number; sampleRuns: number; resinCost: number; gemEquivalentMean: number; gems: readonly number[]; bossMaterial: Readonly<{ mean: number; min: number; max: number }> }>;
export type WeeklyBossRate = Readonly<{ adventureRank: number; sampleRuns: number; discountedResinCost: number; standardResinCost: number; gemEquivalentMean: number; gems: readonly number[]; weeklyMaterial: Readonly<{ mean: number; min: number | null; max: number | null }> }>;
export type CapturedRateMaster = Readonly<{ source: string; domainMastery: readonly DomainRate[]; domainForgery: readonly DomainRate[]; eliteBoss: readonly EliteBossRate[]; weeklyBoss: readonly WeeklyBossRate[] }>;

/** Capture-owned non-artifact rates. Values are copied verbatim from supplied captures. */
export const CAPTURED_RATE_MASTER_V1: CapturedRateMaster = {
  source: "Data Gathering Discord discord.gg/QPGSwJcHrx, supplied captures",
  domainMastery: [
    {difficulty:27,sampleRuns:44,resinCost:20,total:{min:3,max:4},grades:[{grade:1,mean:3.18,min:3,max:4}]},
    {difficulty:28,sampleRuns:89,resinCost:20,total:{min:3,max:4},grades:[{grade:1,mean:2.55,min:2,max:3},{grade:2,mean:1.00,min:1,max:1}]},
    {difficulty:36,sampleRuns:243,resinCost:20,total:{min:3,max:4},grades:[{grade:1,mean:1.79,min:1,max:2},{grade:2,mean:2.00,min:2,max:2}]},
    {difficulty:45,sampleRuns:2952,resinCost:20,total:{min:4,max:6},grades:[{grade:1,mean:2.21,min:2,max:3},{grade:2,mean:1.96,min:0,max:3},{grade:3,mean:0.24,min:0,max:3}]},
  ],
  domainForgery: [
    {difficulty:16,sampleRuns:61,resinCost:20,total:{min:4,max:6},grades:[{grade:1,mean:4.79,min:4,max:6}]},
    {difficulty:21,sampleRuns:78,resinCost:20,total:{min:4,max:5},grades:[{grade:1,mean:2.71,min:2,max:3},{grade:2,mean:2.00,min:2,max:2}]},
    {difficulty:30,sampleRuns:188,resinCost:20,total:{min:4,max:6},grades:[{grade:1,mean:2.23,min:2,max:3},{grade:2,mean:2.78,min:2,max:3},{grade:3,mean:0.22,min:0,max:2}]},
    {difficulty:40,sampleRuns:5850,resinCost:20,total:{min:4,max:7},grades:[{grade:1,mean:2.20,min:2,max:3},{grade:2,mean:2.40,min:0,max:4},{grade:3,mean:0.64,min:0,max:4},{grade:4,mean:0.07,min:0,max:3}]},
  ],
  eliteBoss: [
    {worldLevel:0,sampleRuns:169,resinCost:40,gemEquivalentMean:2.11,gems:[2.11,0,0,0],bossMaterial:{mean:1.56,min:1,max:2}},
    {worldLevel:1,sampleRuns:316,resinCost:40,gemEquivalentMean:2.13,gems:[2.13,0,0,0],bossMaterial:{mean:1.60,min:1,max:2}},
    {worldLevel:2,sampleRuns:100,resinCost:40,gemEquivalentMean:4.98,gems:[1.14,1.28,0,0],bossMaterial:{mean:1.66,min:1,max:2}},
    {worldLevel:3,sampleRuns:428,resinCost:40,gemEquivalentMean:5.35,gems:[1.22,1.37,0,0],bossMaterial:{mean:1.86,min:1,max:2}},
    {worldLevel:4,sampleRuns:210,resinCost:40,gemEquivalentMean:6.84,gems:[1.49,1.37,0.14,0],bossMaterial:{mean:2.00,min:2,max:3}},
    {worldLevel:5,sampleRuns:701,resinCost:40,gemEquivalentMean:7.26,gems:[1.70,1.49,0.12,0],bossMaterial:{mean:2.19,min:2,max:3}},
    {worldLevel:6,sampleRuns:2053,resinCost:40,gemEquivalentMean:8.03,gems:[1.93,1.55,0.12,0.014],bossMaterial:{mean:2.38,min:2,max:3}},
    {worldLevel:7,sampleRuns:4362,resinCost:40,gemEquivalentMean:8.62,gems:[2.15,1.61,0.13,0.017],bossMaterial:{mean:2.56,min:2,max:3}},
    {worldLevel:8,sampleRuns:11476,resinCost:40,gemEquivalentMean:8.64,gems:[2.15,1.60,0.14,0.014],bossMaterial:{mean:2.55,min:2,max:3}},
  ],
  weeklyBoss: [
    {adventureRank:20,sampleRuns:46,discountedResinCost:30,standardResinCost:60,gemEquivalentMean:4.15,gems:[2.98,0,0,0.04],weeklyMaterial:{mean:0.02,min:null,max:null}},
    {adventureRank:25,sampleRuns:71,discountedResinCost:30,standardResinCost:60,gemEquivalentMean:7.72,gems:[2.10,1.49,0,0.04],weeklyMaterial:{mean:0.14,min:null,max:null}},
    {adventureRank:30,sampleRuns:123,discountedResinCost:30,standardResinCost:60,gemEquivalentMean:7.53,gems:[2.38,1.50,0,0.02],weeklyMaterial:{mean:0.27,min:null,max:null}},
    {adventureRank:35,sampleRuns:143,discountedResinCost:30,standardResinCost:60,gemEquivalentMean:11.03,gems:[2.69,1.25,0.22,0.10],weeklyMaterial:{mean:0.60,min:null,max:null}},
    {adventureRank:40,sampleRuns:283,discountedResinCost:30,standardResinCost:60,gemEquivalentMean:11.22,gems:[3.11,1.67,0.24,0.04],weeklyMaterial:{mean:1.10,min:1,max:1}},
    {adventureRank:45,sampleRuns:862,discountedResinCost:30,standardResinCost:60,gemEquivalentMean:12.19,gems:[3.50,1.92,0.26,0.023],weeklyMaterial:{mean:1.56,min:1,max:2}},
    {adventureRank:50,sampleRuns:12050,discountedResinCost:30,standardResinCost:60,gemEquivalentMean:13.02,gems:[3.82,2.02,0.26,0.030],weeklyMaterial:{mean:2.10,min:2,max:3}},
    {adventureRank:55,sampleRuns:2728,discountedResinCost:30,standardResinCost:60,gemEquivalentMean:12.96,gems:[3.84,2.04,0.24,0.032],weeklyMaterial:{mean:2.39,min:2,max:3}},
  ],
};

const rowKey = (family: keyof Omit<CapturedRateMaster, "source">, row: DomainRate | EliteBossRate | WeeklyBossRate): string => {
  if ("difficulty" in row) return `${family}:${row.difficulty}`;
  if ("worldLevel" in row) return `${family}:${row.worldLevel}`;
  return `${family}:${row.adventureRank}`;
};

export function mergeRateMasters(captured: CapturedRateMaster, external: CapturedRateMaster): CapturedRateMaster {
  const merge = <T extends DomainRate | EliteBossRate | WeeklyBossRate>(family: keyof Omit<CapturedRateMaster, "source">, owned: readonly T[], incoming: readonly T[]): T[] => {
    const ownedKeys = new Set(owned.map((row) => rowKey(family, row)));
    return [...owned, ...incoming.filter((row) => !ownedKeys.has(rowKey(family, row)))];
  };
  return {
    source: captured.source,
    domainMastery: merge("domainMastery", captured.domainMastery, external.domainMastery),
    domainForgery: merge("domainForgery", captured.domainForgery, external.domainForgery),
    eliteBoss: merge("eliteBoss", captured.eliteBoss, external.eliteBoss),
    weeklyBoss: merge("weeklyBoss", captured.weeklyBoss, external.weeklyBoss),
  };
}

// V1 is a verbatim archive. In particular its weekly AR buckets mix domain
// and open-world challenges and cannot be used as boss levels.
export type RateEvidence = Readonly<{
  kind: "Observed" | "Reference" | "Personal";
  source: string;
  url: string;
  reviewedOn: string;
  confidence: "Limited" | "Moderate" | "Self-reported";
}>;

const reviewedOn = "2026-12-27";
const observed = <T extends { sampleRuns: number }>(row: T): T & { evidence: RateEvidence } => ({
  ...row,
  evidence: {
    kind: "Observed", source: "Data Gathering", url: "https://gensheets.co.uk/genshin-impact-drop-rates/",
    reviewedOn, confidence: row.sampleRuns < 300 ? "Limited" : "Moderate",
  },
});

// Frequency counts from the Japanese wiki's drop notes. Preserve the exact
// ratios for estimates, especially when rounding up an integer number of runs.
const wl9Runs = 126;
const wl9Gems = [286, 197, 12, 2];
const wl9: EliteBossRate & { evidence: RateEvidence } = {
  worldLevel: 9, sampleRuns: wl9Runs, resinCost: 40,
  gems: wl9Gems.map((count) => count / wl9Runs),
  gemEquivalentMean: wl9Gems.reduce((total, count, tier) => total + count * 3 ** tier, 0) / wl9Runs,
  bossMaterial: { mean: (117 * 3 + 9 * 4) / wl9Runs, min: 3, max: 4 },
  evidence: {
    kind: "Observed", source: "Japanese Genshin Wiki",
    url: "https://wikiwiki.jp/genshinwiki/ゲームシステム/征討の花#b13c9fe2",
    reviewedOn, confidence: "Limited",
  },
};

export const weeklyClaimCosts = { discountedResinCost: 30, standardResinCost: 60 } as const;
export type WeeklyRewardRate = Readonly<{
  bossLevel: number;
  sampleRuns: null;
  weeklyMaterial: Readonly<{ mean: number; min: number; max: number }>;
  gemEquivalentMean: number;
  gems: readonly number[];
  evidence: RateEvidence;
}> & typeof weeklyClaimCosts & (
  | { readonly kind: "trounce"; readonly minAdventureRank: number }
  | { readonly kind: "andrius"; readonly worldLevel: number }
);

// Reference distributions by *enemy* level, not samples. The 100–104
// bracket has its own published entry. There is no WL extrapolation.
// https://genshin-impact.fandom.com/wiki/Loot_System/Material_Drop_Distribution
// https://wiki.biligame.com/ys/掉落系统学/常用数据
const weeklyTier = (mean: number, min: number, max: number, gems: readonly number[]) => ({
  weeklyMaterial: { mean, min, max },
  gemEquivalentMean: gems.reduce((sum, value, tier) => sum + value * 3 ** tier, 0),
  gems, ...weeklyClaimCosts, sampleRuns: null,
  evidence: {
    kind: "Reference", source: "Genshin Impact Wiki", reviewedOn, confidence: "Moderate",
    url: "https://genshin-impact.fandom.com/wiki/Loot_System/Material_Drop_Distribution#Weekly_Talent_Level-Up_Materials",
  } as const,
});
const level70 = weeklyTier(1, 1, 1, [3.157, 1.8617, 0.2106, 0]);
const level80 = weeklyTier(1.55, 1, 2, [3.4963, 1.9518, 0.2325, 0.0233]);
const level90 = weeklyTier(2.1, 2, 3, [3.8343, 2.0423, 0.2556, 0.025]);
const level94 = weeklyTier(2.4, 2, 3, [3.8343, 2.0423, 0.2556, 0.025]);
const weeklyBoss: readonly WeeklyRewardRate[] = [
  { kind: "trounce", minAdventureRank: 40, bossLevel: 70, ...level70 },
  { kind: "trounce", minAdventureRank: 45, bossLevel: 80, ...level80 },
  { kind: "trounce", minAdventureRank: 50, bossLevel: 90, ...level90 },
  { kind: "andrius", worldLevel: 5, bossLevel: 73, ...level70 },
  { kind: "andrius", worldLevel: 6, bossLevel: 84, ...level80 },
  { kind: "andrius", worldLevel: 7, bossLevel: 92, ...level90 },
  { kind: "andrius", worldLevel: 8, bossLevel: 94, ...level94 },
  { kind: "andrius", worldLevel: 9, bossLevel: 104, ...level94,
    evidence: { ...level94.evidence, confidence: "Limited" } },
];

export const DROP_RATE_MASTER_V2 = {
  version: "v2", reviewedOn,
  domainMastery: CAPTURED_RATE_MASTER_V1.domainMastery.map(observed),
  domainForgery: CAPTURED_RATE_MASTER_V1.domainForgery.map(observed),
  eliteBoss: [...CAPTURED_RATE_MASTER_V1.eliteBoss.map(observed), wl9],
  weeklyBoss,
} as const;

export const WORLD_LEVEL_MASTER_V2 = Array.from({ length: 12 }, (_, worldLevel) => ({
  worldLevel, active: DROP_RATE_MASTER_V2.eliteBoss.some((row) => row.worldLevel === worldLevel),
}));

export function trounceLevels(adventureRank: number) {
  return weeklyBoss.filter((rate) => rate.kind === "trounce" && rate.minAdventureRank <= adventureRank);
}

export type WeeklyRateSettings = Readonly<{
  adventureRank: number; worldLevel: number; weeklyDomainLevels?: Readonly<Record<string, number>> | undefined;
}>;

/** Takes the same canonical source ID used by the weekly claim lock. */
export function getWeeklyBossRate(sourceId: string, settings: WeeklyRateSettings) {
  if (sourceId === "Wolf of the North" || sourceId.toLowerCase() === "andrius") {
    return weeklyBoss.find((rate) => rate.kind === "andrius" && rate.worldLevel === settings.worldLevel);
  }
  const available = trounceLevels(settings.adventureRank);
  const selected = settings.weeklyDomainLevels?.[sourceId];
  return available.find((rate) => rate.bossLevel === selected) ?? available.at(-1);
}

export function getEliteBossRate(worldLevel: number): Readonly<{ status: "active"; rate: EliteBossRate }> | Readonly<{ status: "blocked"; blocker: string }> {
  const master = WORLD_LEVEL_MASTER_V2.find((row) => row.worldLevel === worldLevel);
  if (master === undefined) return { status: "blocked", blocker: `World Level ${worldLevel} is outside master data` };
  if (!master.active) return { status: "blocked", blocker: `World Level ${worldLevel} is inactive; no rate fallback or extrapolation is allowed` };
  const rate = DROP_RATE_MASTER_V2.eliteBoss.find((row) => row.worldLevel === worldLevel);
  return rate === undefined ? { status: "blocked", blocker: `World Level ${worldLevel} has no captured rate` } : { status: "active", rate };
}
