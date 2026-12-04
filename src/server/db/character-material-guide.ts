import { materialLocalAssetUrl, toLocalAssetUrl } from "../../shared/assets";
import type { CharacterMaterialGuide, GuideItem } from "../../shared/material-guide";
import { buildMaterialGuide, displayMaterialGuide, readGuideParts, type GuideCharacter } from "../providers/character-material-guide";

type GuideRow = GuideCharacter & { saved: string | null };

function localizeGuideAssets(guide: CharacterMaterialGuide): CharacterMaterialGuide {
  const localizeItem = (item: GuideItem): GuideItem => ({
    ...item,
    imageUrl: materialLocalAssetUrl(item.imageUrl, item.id),
  });
  return {
    ...guide,
    artUrl: toLocalAssetUrl(guide.artUrl),
    portraitUrl: toLocalAssetUrl(guide.portraitUrl),
    ascension: guide.ascension.map(localizeItem),
    talents: guide.talents.map(localizeItem),
    common: guide.common.map(localizeItem),
  };
}

/**
 * Serves only synchronized D1 material guide snapshots with same-origin asset URLs.
 * Never fetches upstream provider data passively while the user is browsing.
 */
export async function getCharacterMaterialGuide(db: D1Database, id: string): Promise<CharacterMaterialGuide | null> {
  const row = await db.prepare(`SELECT c.id AS characterId,c.name,c.release_state AS state,COALESCE(s.version,c.version) AS version,
    c.asset_url AS portraitUrl,c.material_guide AS saved
    FROM characters c LEFT JOIN provider_snapshots s ON s.id=c.source_snapshot_id WHERE c.id=? AND c.release_state IN ('released','prerelease')`).bind(id).first<GuideRow>();
  if (!row) return null;
  if (row.saved) {
    return localizeGuideAssets(displayMaterialGuide(JSON.parse(row.saved) as CharacterMaterialGuide));
  }
  const character: GuideCharacter = {
    characterId: id,
    name: row.name,
    state: row.state,
    version: row.version,
    portraitUrl: toLocalAssetUrl(row.portraitUrl),
  };
  const empty = buildMaterialGuide(character, readGuideParts(null, id), new Map(), false);
  return {
    ...empty,
    sourceUrl: null,
    note: "The material guide will be available after the next master data sync in Settings.",
  };
}
