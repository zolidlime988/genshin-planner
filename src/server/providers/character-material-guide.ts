import { isTravelerProfileId } from "../../shared/traveler";
import type { CharacterMaterialGuide, GuideItem } from "../../shared/material-guide";
import type { LunarisMaterialListItem } from "./lunaris";

const assets = "https://api.lunaris.moe/data/assets";
const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string,unknown> : {};
const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const materialId = /^\d{1,12}$/;
const quality: Record<string,number> = { QUALITY_NONE:1, QUALITY_GRAY:1, QUALITY_WHITE:1, QUALITY_GREEN:2, QUALITY_BLUE:3, QUALITY_PURPLE:4, QUALITY_ORANGE:5, QUALITY_ORANGE_SP:5 };
const weapons: Record<string,string> = {WEAPON_BOW:"Bow",WEAPON_CLAYMORE:"Claymore",WEAPON_SWORD_ONE_HAND:"Sword",WEAPON_POLE:"Polearm",WEAPON_CATALYST:"Catalyst"};
const elements = new Set(["Cryo","Electro","Hydro","Dendro","Pyro","Anemo","Geo"]);
type Amount = { id: string; quantity: number };
type GuideParts = { element: string | null; weapon: string | null; rarity: number | null; artUrl: string | null;
  ascension: Amount[]; talents: Amount[]; common: Amount[]; incomplete: boolean };
export type GuideCharacter = Pick<CharacterMaterialGuide, "characterId"|"name"|"state"|"version"|"portraitUrl">;
export const detailUrl = (version: string, id: string) => `https://api.lunaris.moe/data/${version}/en/char/${encodeURIComponent(id)}.json`;

/** Keep exactly the published base-grade counts. No grade conversion or estimated drops. */
export function readGuideParts(detail: unknown, id: string): GuideParts {
  const d = record(detail), info = record(d.info), asc = record(d.ascension), tal = record(record(d.skills).leveling);
  let incomplete = false;
  function group(input: unknown, required = true): Amount[] {
    const rows = Object.entries(record(input));
    if (!rows.length && required) incomplete = true;
    return rows.flatMap(([id,n]) => {
      if (!materialId.test(id) || !positive(n)) { incomplete = true; return []; }
      return [{id,quantity:n}];
    });
  }
  const icon = record(d.icons).forward;
  const match = typeof icon === "string" && /^UI_AvatarIcon_([\w]+)$/.exec(icon);
  const { element, weapon, rarity } = info;
  return { element: typeof element === "string" && elements.has(element) ? element : null,
    weapon: typeof weapon === "string" ? weapons[weapon] ?? null : null,
    rarity: typeof rarity === "string" ? quality[rarity] ?? null : positive(rarity) && rarity <= 5 ? rarity : null,
    artUrl: match ? `${assets}/gachaimg/UI_Gacha_AvatarImg_${match[1]}.webp` : null,
    ascension: [...group(asc.elemental),...group(asc.elitemonster,!isTravelerProfileId(id)),...group(asc.speciality),...group(asc.worldmonster)],
    talents: [...group(tal.books),...group(tal.worldmonster),...group(tal.weekly),...group(positive(tal.crown) ? {"104319":tal.crown} : tal.crown)],
    common: [...group(asc.exp),...group({ "202":asc["202"] ?? asc.mora })], incomplete };
}

export function buildMaterialGuide(character: GuideCharacter, parts: GuideParts,
  materials: ReadonlyMap<string,LunarisMaterialListItem>, verified: boolean): CharacterMaterialGuide {
  let incomplete = parts.incomplete;
  function resolve(items: Amount[]): GuideItem[] {
    return items.flatMap(({id,quantity}) => {
      const m = materials.get(id);
      if (!m || !m.name.trim() || m.name === id) { incomplete = true; return []; }
      const icon = m.icon?.replace(/\.webp$/i,"");
      return [{ id, name: m.name, quantity, imageUrl: icon && /^[\w]+$/.test(icon) ? `${assets}/items/${icon}.webp` : null,
        rarity: m.qualityType ? quality[m.qualityType] ?? null : null }];
    });
  }
  const ascension = resolve(parts.ascension), talents = resolve(parts.talents), common = resolve(parts.common);
  const beta = character.state === "prerelease";
  const status = !ascension.length && !talents.length && !common.length ? "unavailable" :
    incomplete ? "partial" : beta ? "preview" : verified ? "verified" : "partial";
  const note = status === "unavailable" ? "Lunaris has not supplied usable material details for this character in this version." :
    incomplete ? "Some quantities or item names are unavailable. Only materials identified by Lunaris are shown." :
    beta ? "Prerelease quantities and materials may change before release." :
    !verified ? "These published materials have not been fully verified for farming estimates." : null;
  return { ...character, element:parts.element, weapon:parts.weapon, rarity:parts.rarity,
    artUrl:parts.artUrl, sourceUrl:detailUrl(character.version,character.characterId), status, ascension,talents,common,note };
}

/** Some beta dictionary entries literally contain "???". Keep the published
 * quantity, tier and artwork while making that uncertainty legible. */
export function displayMaterialGuide(guide: CharacterMaterialGuide): CharacterMaterialGuide {
  const unnamed = new Set<string>();
  const label = (item: GuideItem): GuideItem => {
    if (!/^[?？\s]+$/.test(item.name)) return item;
    unnamed.add(item.id);
    return { ...item, name: `Unconfirmed material (${item.id})` };
  };
  const ascension = guide.ascension.map(label), talents = guide.talents.map(label), common = guide.common.map(label);
  if (!unnamed.size) return guide;
  const unknown = `Lunaris has not confirmed ${unnamed.size === 1 ? "the name for item" : "names for items"} ${[...unnamed].join(", ")}. Quantities are shown as published.`;
  return { ...guide,ascension,talents,common,status:guide.status === "verified" ? "partial" : guide.status,
    note:guide.status === "partial" && guide.note ? guide.note + " " + unknown : unknown };
}
