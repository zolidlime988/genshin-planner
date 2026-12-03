import type { CharacterMaterialGuide } from "../../shared/material-guide";
import { buildMaterialGuide, displayMaterialGuide, detailUrl, readGuideParts, type GuideCharacter } from "../providers/character-material-guide";
import { fetchLunarisMaterialList, type FetchLike } from "../providers/lunaris";
import { root, timedFetch } from "../master-sync/source";

type GuideRow = GuideCharacter & { saved: string | null; provider: string | null; stamp: string; catalogUrl: string | null; verified: number };
export async function getCharacterMaterialGuide(db: D1Database, id: string, fetcher: FetchLike = timedFetch): Promise<CharacterMaterialGuide | null> {
  const row = await db.prepare(`SELECT c.id AS characterId,c.name,c.release_state AS state,COALESCE(s.version,c.version) AS version,
    c.asset_url AS portraitUrl,c.material_guide AS saved,s.provider,c.source_stamp AS stamp,c.source_url AS catalogUrl,
    EXISTS(SELECT 1 FROM requirement_sets r WHERE r.entity_kind='character' AND r.entity_id=c.id AND r.active=1 AND r.source_snapshot_id=c.source_snapshot_id) AS verified
    FROM characters c LEFT JOIN provider_snapshots s ON s.id=c.source_snapshot_id WHERE c.id=? AND c.release_state IN ('released','prerelease')`).bind(id).first<GuideRow>();
  if (!row) return null;
  if (row.saved) return displayMaterialGuide(JSON.parse(row.saved) as CharacterMaterialGuide);
  // The version on a discovery entry can be the character's debut. Its list URL
  // identifies the snapshot that actually published the detail and material files.
  const discovery = row.stamp === "lunaris-character-list" && !row.provider;
  const listVersion = discovery ? /^https:\/\/api\.lunaris\.moe\/data\/(\d+\.\d+(?:\.\d+)?)\/charlist\.json$/.exec(row.catalogUrl ?? "")?.[1] : undefined;
  const version = listVersion ?? row.version;
  const character: GuideCharacter = { characterId:id,name:row.name,state:row.state,version,portraitUrl:row.portraitUrl };
  const empty = buildMaterialGuide(character,readGuideParts(null,id),new Map(),false);
  if ((row.provider !== "lunaris" && !discovery) || !/^\d+\.\d+(?:\.\d+)?$/.test(version)) {
    return {...empty, sourceUrl:null, note:"The material guide will be available after this character is synchronized with Lunaris."};
  }
  // Characters can appear via lightweight discovery before the next full master
  // sync. Read the matching published version without creating a plan or writing to D1.
  try {
    const response = await fetcher(detailUrl(version,id));
    if (response.status === 404) return empty;
    if (!response.ok) throw new Error("Detail temporarily unavailable");
    const parts = readGuideParts(await response.json(),id);
    const materialRows = await fetchLunarisMaterialList(fetcher,root,version);
    return displayMaterialGuide(buildMaterialGuide(character,parts,new Map(materialRows.map((m)=>[m.stableId,m])),!!row.verified));
  } catch {
    return {...empty, note:"The material guide could not be loaded from Lunaris. Try again later."};
  }
}
