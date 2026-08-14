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

export const WORLD_LEVEL_MASTER_V1 = Array.from({ length: 12 }, (_, worldLevel) => ({ worldLevel, active: worldLevel <= 8 })) as ReadonlyArray<Readonly<{ worldLevel: number; active: boolean }>>;

export function getEliteBossRate(worldLevel: number): Readonly<{ status: "active"; rate: EliteBossRate }> | Readonly<{ status: "blocked"; blocker: string }> {
  const master = WORLD_LEVEL_MASTER_V1.find((row) => row.worldLevel === worldLevel);
  if (master === undefined) return { status: "blocked", blocker: `World Level ${worldLevel} is outside master data` };
  if (!master.active) return { status: "blocked", blocker: `World Level ${worldLevel} is inactive; no rate fallback or extrapolation is allowed` };
  const rate = CAPTURED_RATE_MASTER_V1.eliteBoss.find((row) => row.worldLevel === worldLevel);
  return rate === undefined ? { status: "blocked", blocker: `World Level ${worldLevel} has no captured rate` } : { status: "active", rate };
}
