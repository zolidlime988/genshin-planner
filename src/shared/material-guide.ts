/** Read-only catalog data. Preview quantities never become Planner requirements. */
export type GuideItem = { id: string; name: string; quantity: number; imageUrl: string | null; rarity: number | null };
export type CharacterMaterialGuide = {
  characterId: string; name: string; state: "released" | "prerelease"; version: string;
  element: string | null; weapon: string | null; rarity: number | null; artUrl: string | null; portraitUrl: string | null;
  sourceUrl: string | null; status: "verified" | "preview" | "partial" | "unavailable";
  ascension: GuideItem[]; talents: GuideItem[]; common: GuideItem[]; note: string | null;
};
