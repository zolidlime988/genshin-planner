export const GENERIC_TRAVELER_CHARACTER_IDS = ["10000134", "10000135"] as const;

export const TRAVELER_ELEMENTS = ["ANEMO", "GEO", "ELECTRO", "DENDRO", "HYDRO", "PYRO", "CRYO"] as const;
export type TravelerElement = typeof TRAVELER_ELEMENTS[number];

export type TravelerProfile = Readonly<{
  avatarId: "10000005" | "10000007";
  element: TravelerElement;
  label: string;
}>;

const elementLabels: Readonly<Record<TravelerElement, string>> = {
  ANEMO: "Anemo",
  GEO: "Geo",
  ELECTRO: "Electro",
  DENDRO: "Dendro",
  HYDRO: "Hydro",
  PYRO: "Pyro",
  CRYO: "Cryo",
};

export const CRYO_TRAVELER_CHARACTER_ID = "10000005_CRYO";

export function parseTravelerProfileId(characterId: string): TravelerProfile | null {
  const match = /^(10000005|10000007)_([A-Z]+)$/.exec(characterId);
  if (match === null || !TRAVELER_ELEMENTS.includes(match[2] as TravelerElement)) return null;
  const element = match[2] as TravelerElement;
  return { avatarId: match[1] as TravelerProfile["avatarId"], element, label: elementLabels[element] };
}

export function isTravelerProfileId(characterId: string): boolean {
  return parseTravelerProfileId(characterId) !== null;
}

export function isGenericTravelerId(characterId: string): boolean {
  return (GENERIC_TRAVELER_CHARACTER_IDS as readonly string[]).includes(characterId);
}

export function travelerCatalogName(characterId: string, fallback: string): string {
  const profile = parseTravelerProfileId(characterId);
  return profile === null ? fallback : `Traveler · ${profile.label}`;
}

export type TravelerTalentBookScheduleEntry = Readonly<{
  targetLevel: number;
  materialId: string;
  grade: 0 | 1 | 2;
}>;

/** Version 7.0 Cryo Traveler alternates Charity, Fortitude, and Glory by talent level. */
export const CRYO_TRAVELER_TALENT_BOOK_SCHEDULE_V1: readonly TravelerTalentBookScheduleEntry[] = [
  { targetLevel: 2, materialId: "104365", grade: 0 },
  { targetLevel: 3, materialId: "104368", grade: 1 },
  { targetLevel: 4, materialId: "104371", grade: 1 },
  { targetLevel: 5, materialId: "104365", grade: 1 },
  { targetLevel: 6, materialId: "104368", grade: 1 },
  { targetLevel: 7, materialId: "104371", grade: 2 },
  { targetLevel: 8, materialId: "104365", grade: 2 },
  { targetLevel: 9, materialId: "104368", grade: 2 },
  { targetLevel: 10, materialId: "104371", grade: 2 },
];

export const CRYO_TRAVELER_TALENT_BOOK_FAMILY_IDS = ["104365", "104368", "104371"] as const;
