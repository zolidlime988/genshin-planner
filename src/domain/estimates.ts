import type { DomainRate, EliteBossRate, WeeklyBossRate, WeeklyRewardRate } from "./rates";

export type RunEstimate = Readonly<{ runs: number; resin: number; label: string }>;
export type UnavailableEstimate = Readonly<{ status: "unavailable"; label: string }>;

const canSatisfy = (required: readonly number[], yields: readonly number[], runs: number): boolean => {
  const available = Array.from({ length: Math.max(required.length, yields.length) }, (_, index) => (yields[index] ?? 0) * runs);
  for (let grade = available.length - 1; grade >= 0; grade -= 1) {
    const need = required[grade] ?? 0;
    const exact = Math.min(available[grade] ?? 0, need);
    available[grade] = (available[grade] ?? 0) - exact;
    const shortage = need - exact;
    if (shortage > 1e-9) {
      if (grade === 0) return false;
      const lowerRequired = shortage * 3;
      required = required.map((amount, index) => index === grade - 1 ? amount + lowerRequired : amount);
    }
  }
  return true;
};

const minimumRuns = (required: readonly number[], yields: readonly number[]): number => {
  if (required.every((amount) => amount === 0)) return 0;
  for (let runs = 1; runs <= 1_000_000; runs += 1) if (canSatisfy([...required], yields, runs)) return runs;
  return Number.POSITIVE_INFINITY;
};

export function estimateDomainRuns(required: readonly number[], rate: DomainRate): Readonly<{ expected: RunEstimate; best: RunEstimate; conservative: RunEstimate }> {
  const yields = (kind: "mean" | "min" | "max"): number[] => {
    const result = Array<number>(required.length).fill(0);
    for (const grade of rate.grades) result[grade.grade - 1] = grade[kind];
    return result;
  };
  const make = (kind: "mean" | "min" | "max", label: string): RunEstimate => {
    const runs = minimumRuns(required, yields(kind));
    return { runs, resin: runs * rate.resinCost, label };
  };
  return {
    expected: make("mean", "captured sample mean"),
    best: make("max", "derived per-grade observed maxima; not a joint-run guarantee"),
    conservative: make("min", "derived per-grade observed minima; not a joint-run guarantee"),
  };
}

// A quotient such as 1039 / (1039 / 126) can land one floating-point step above 126.
function wholeRuns(amount: number, perRun: number) {
  const runs = amount / perRun;
  return Math.ceil(runs - Number.EPSILON * runs);
}

export function estimateEliteBossRuns(required: Readonly<{ bossMaterial: number; gemEquivalent: number }>, rate: EliteBossRate) {
  const gemRuns = wholeRuns(required.gemEquivalent, rate.gemEquivalentMean);
  const make = (bossYield: number, label: string): RunEstimate => {
    const runs = Math.max(wholeRuns(required.bossMaterial, bossYield), gemRuns);
    return { runs, resin: runs * rate.resinCost, label };
  };
  const expected = make(rate.bossMaterial.mean, "captured sample mean with overlapping outputs");
  const bossRuns = wholeRuns(required.bossMaterial, rate.bossMaterial.mean);
  return {
    expected,
    best: make(rate.bossMaterial.max, "derived observed boss-material maximum with mean gem output; not a joint-run guarantee"),
    conservative: make(rate.bossMaterial.min, "derived observed boss-material minimum with mean gem output; not a joint-run guarantee"),
    limitingOutput: bossRuns >= gemRuns ? "bossMaterial" : "gemEquivalent",
  } as const;
}

export const weeklyBossAssumption = "The forecast counts all talent drops from the same weekly boss. It assumes you have enough Dream Solvent to convert them.";

export function estimateWeeklyBossRuns(required: Readonly<{ weeklyMaterial: number; gemEquivalent: number }>, rate: WeeklyBossRate | WeeklyRewardRate, discountedClaims: number) {
  const make = (talentDropsPerClaim: number, label: string): RunEstimate => {
    const runs = Math.max(wholeRuns(required.weeklyMaterial, talentDropsPerClaim), wholeRuns(required.gemEquivalent, rate.gemEquivalentMean));
    const discounted = Math.min(runs, Math.max(0, discountedClaims));
    return { runs, resin: discounted * rate.discountedResinCost + (runs - discounted) * rate.standardResinCost, label };
  };
  const basis = "bossLevel" in rate ? `Lv. ${rate.bossLevel} reference` : "captured";
  const expected = make(rate.weeklyMaterial.mean, `${basis} mean with overlapping outputs`);
  const discountedClaimsUsed = Math.min(expected.runs, Math.max(0, discountedClaims));
  const best: RunEstimate | UnavailableEstimate = rate.weeklyMaterial.max === null
    ? { status: "unavailable", label: "captured weekly-material maximum unavailable" }
    : make(rate.weeklyMaterial.max, `${basis} weekly-material maximum with mean gem output`);
  const conservative: RunEstimate | UnavailableEstimate = rate.weeklyMaterial.min === null
    ? { status: "unavailable", label: "captured weekly-material minimum unavailable" }
    : make(rate.weeklyMaterial.min, `${basis} weekly-material minimum with mean gem output`);
  return {
    expected,
    best,
    conservative,
    assumption: weeklyBossAssumption,
    discountedClaimsUsed,
    remainingDiscountedClaims: Math.max(0, discountedClaims - discountedClaimsUsed),
  } as const;
}
