import type { CharacterProgress, ProgressionPoint } from "./progression";
import type { WeeklyConversion } from "./inventory";

export type Upgrade = Readonly<{ character: CharacterProgress; weapon?: ProgressionPoint }>;
export type MaterialCost = Readonly<{
  materialId: string;
  required: number[];
  available: number[];
  spend: number[];
  crafted: number[];
  missing: number[];
  weeklyConversions?: readonly WeeklyConversion[];
}>;
export type MaterialPreview = Readonly<{ materials: MaterialCost[]; canApply: boolean }>;

export const materialUsePath = (planId: string) => `/api/character-plans/${encodeURIComponent(planId)}/materials`;

export function characterChanged(from: CharacterProgress, to: CharacterProgress): boolean {
  return from.level !== to.level || from.ascension !== to.ascension || from.talents.some((n, i) => n !== to.talents[i]);
}

export function legalProgressionPoint(level: number, ascension: number): boolean {
  const minimum = [1, 20, 40, 50, 60, 70, 80][ascension];
  const maximum = [20, 40, 50, 60, 70, 80, 90][ascension];
  return minimum !== undefined && maximum !== undefined && level >= minimum && level <= maximum;
}

// Base levels only, before constellation bonuses. https://keqingmains.com/misc/newbie-guide/
export const talentCap = (ascension: number): number => [1, 1, 2, 4, 6, 8, 10][ascension] ?? 1;
