type YieldRange = Readonly<{ min: number; max: number }>;
type LeyLineMaster = Readonly<{ version: string; provenance: string; resinCost: number; byWorldLevel: Readonly<Record<number, YieldRange>> }>;

// Both Blossoms cap at WL6 through WL9: https://wikiwiki.jp/genshinwiki/地脈の花芽
/** Fixed Blossoms of Wealth yields, isolated from capture-derived drop rates. */
export const MORA_LEY_LINE_YIELDS_V2: LeyLineMaster = {
  version: "mora-v2",
  provenance: "Released Ley Line Outcrop reward table; fixed yields by unlocked World Level",
  resinCost: 20,
  byWorldLevel: {
    0: { min: 12_000, max: 12_000 }, 1: { min: 20_000, max: 20_000 },
    2: { min: 28_000, max: 28_000 }, 3: { min: 36_000, max: 36_000 },
    4: { min: 44_000, max: 44_000 }, 5: { min: 52_000, max: 52_000 },
    6: { min: 60_000, max: 60_000 }, 7: { min: 60_000, max: 60_000 }, 8: { min: 60_000, max: 60_000 },
    9: { min: 60_000, max: 60_000 },
  },
};

/** Fixed Blossoms of Revelation reward ranges expressed as character XP. */
export const EXP_LEY_LINE_YIELDS_V2: LeyLineMaster = {
  version: "character-exp-v2",
  provenance: "Released Ley Line Outcrop reward table; book ranges converted to character XP",
  resinCost: 20,
  byWorldLevel: {
    0: { min: 15_000, max: 20_000 }, 1: { min: 25_000, max: 30_000 },
    2: { min: 40_000, max: 45_000 }, 3: { min: 55_000, max: 60_000 },
    4: { min: 70_000, max: 95_000 }, 5: { min: 90_000, max: 115_000 },
    6: { min: 110_000, max: 135_000 }, 7: { min: 110_000, max: 135_000 }, 8: { min: 110_000, max: 135_000 },
    9: { min: 110_000, max: 135_000 },
  },
};

export function estimateLeyLineRuns(kind: "mora" | "experience", required: number, worldLevel: number) {
  const master = kind === "mora" ? MORA_LEY_LINE_YIELDS_V2 : EXP_LEY_LINE_YIELDS_V2;
  const yields = master.byWorldLevel[worldLevel];
  if (yields === undefined) throw new RangeError(`No active ${kind} Ley Line yield for World Level ${worldLevel}`);
  const estimate = (yieldAmount: number, label: string) => {
    const runs = Math.ceil(Math.max(0, required) / yieldAmount);
    return { runs, resin: runs * master.resinCost, label };
  };
  return {
    expected: estimate((yields.min + yields.max) / 2, "fixed Ley Line yield"),
    best: estimate(yields.max, "fixed Ley Line maximum"),
    conservative: estimate(yields.min, "fixed Ley Line minimum"),
  };
}
