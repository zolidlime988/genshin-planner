import type { SyncChange } from "../../shared/master-sync";
import type { fetchLunarisManifest } from "../providers/lunaris";
import { type Command, type MasterDB, sql } from "./db";
import { root, type Prepared, type StageRow } from "./source";
import { stamp } from "./runs";

type Updated = Extract<Awaited<ReturnType<typeof fetchLunarisManifest>>, { status: "updated" }>;
const stage = "master_sync_stage";
const guard = (id: string) => sql("UPDATE master_sync_runs SET stage='Activating' WHERE id=?", id);

export async function stageRows(db: MasterDB, id: string, rows: StageRow[]) {
  const insert = `INSERT INTO ${stage}(run_id,kind,entity_id,name,data)
    SELECT ?1,value->>'kind',value->>'id',value->>'name',value->'data' FROM json_each(?2)
    WHERE EXISTS (SELECT 1 FROM master_sync_runs WHERE id=?1 AND status='running')
    ON CONFLICT(run_id,kind,entity_id) DO UPDATE SET name=excluded.name,data=excluded.data`;
  const commands: Command[] = [];
  let items: string[] = [], bytes = 0;
  const flush = () => { if (items.length) commands.push(sql(insert, id, "[" + items.join(",") + "]")); items = []; bytes = 0; };
  for (const row of rows) {
    const item = JSON.stringify(row), size = new TextEncoder().encode(item).length + 1;
    if (bytes + size > 40_000) flush();
    items.push(item); bytes += size;
  }
  flush();
  for (let i = 0; i < commands.length; i += 10) await db.write(commands.slice(i, i + 10));
}

const fromStage = (kind: string) => `FROM ${stage} s WHERE s.run_id=?1 AND s.kind='${kind}'`;
const field = (key: string) => `json_extract(s.data,'$.${key}')`;
const differs = (pairs: [string,string][]) => pairs.map(([left,right]) => `${left} IS NOT ${field(right)}`).join(" OR ");
const catalogDelta = (category: string, kind: string, table: string, fields: [string,string][], extra = "0") =>
  `SELECT '${category}' AS category,s.name,CASE WHEN old.id IS NULL THEN 'added' WHEN old.name IS NOT s.name OR ${differs(fields)} OR ${extra} THEN 'updated' END AS action
    FROM ${stage} s LEFT JOIN ${table} old ON old.id=s.entity_id WHERE s.run_id=?1 AND s.kind='${kind}'`;
const meta = (key: string): [string,string] => [`json_extract(old.metadata,'$.${key}')`, "metadata." + key];
const absent = (kind: string, id: string) => `NOT EXISTS (SELECT 1 FROM ${stage} s WHERE s.run_id=?1 AND s.kind='${kind}' AND s.entity_id=${id})`;
const lostCost = `EXISTS (SELECT 1 FROM ${stage} s WHERE s.run_id=?1 AND s.kind=r.entity_kind AND s.entity_id=r.entity_id)
   AND NOT EXISTS (SELECT 1 FROM ${stage} s WHERE s.run_id=?1 AND s.kind=r.entity_kind||'-cost' AND s.entity_id=r.entity_id)`;
// D1 limits compound SELECT terms. Summarize each delta independently in
// the same transaction, before any live records change.
const deltas = [
  catalogDelta("Characters", "character", "characters", [["old.asset_url","assetUrl"],["old.release_state","releaseState"],meta("detailHash"),meta("enrichmentHash"),meta("placeholder"),meta("firstLiveVersion")],
    "json_remove(old.material_guide,'$.sourceUrl','$.version') IS NOT json_remove(s.data->'guide','$.sourceUrl','$.version')"),
  catalogDelta("Weapons", "weapon", "weapons", [["old.asset_url","assetUrl"],["old.rarity","rarity"],["old.weapon_type","weaponType"],meta("channel"),meta("detailHash"),meta("placeholder"),meta("rarityVerified")]),
  catalogDelta("Materials", "material", "materials", [["old.kind","kind"],meta("imageUrl"),
    ["CASE WHEN json_type(s.data,'$.metadata.source') IS NOT NULL THEN json_extract(old.metadata,'$.source') END","metadata.source"]],"old.active!=1"),
  `SELECT CASE s.kind WHEN 'character-cost' THEN 'Character costs' ELSE 'Weapon costs' END,s.name,
    CASE WHEN r.id IS NULL THEN 'added' WHEN json(r.requirements) IS NOT json(s.data->'requirements') THEN 'updated' END
    FROM ${stage} s LEFT JOIN requirement_sets r ON r.entity_id=s.entity_id AND s.kind=r.entity_kind||'-cost' AND r.active=1
    WHERE s.run_id=?1 AND s.kind IN ('character-cost','weapon-cost')`,
  `SELECT 'Characters',old.name,'archived' FROM characters old WHERE old.release_state='prerelease' AND ${absent("character","old.id")}`,
  `SELECT 'Weapons',old.name,'archived' FROM weapons old WHERE old.metadata->>'channel'='prerelease' AND ${absent("weapon","old.id")}`,
  `SELECT CASE r.entity_kind WHEN 'character' THEN 'Character costs' ELSE 'Weapon costs' END,s.name,'deactivated'
    FROM requirement_sets r JOIN ${stage} s ON s.run_id=?1 AND s.kind=r.entity_kind AND s.entity_id=r.entity_id WHERE r.active=1 AND ${lostCost}`,
];
const summarize = (delta: string, id: string) => sql(`WITH changes(category,name,action) AS (${delta}),
  ranked AS (SELECT *,row_number() OVER (PARTITION BY category,action ORDER BY name) n FROM changes WHERE action IS NOT NULL),
  grouped AS (SELECT category,action,count(*) total,json_group_array(name) FILTER (WHERE n<=4) examples FROM ranked GROUP BY category,action)
  UPDATE master_sync_runs SET summary=(SELECT json_group_array(json(item)) FROM (
    SELECT value AS item FROM json_each(master_sync_runs.summary) UNION ALL
    SELECT json_object('category',category,'action',action,'count',total,'examples',json(examples)) FROM grouped)) WHERE id=?1`,id);

export async function unchanged(db: MasterDB, id: string, assetChange: SyncChange | null = null) {
  const now = stamp();
  const result = assetChange ? "updated" : "unchanged";
  const summary = JSON.stringify(assetChange ? [assetChange] : []);
  await db.write([guard(id),
    sql("UPDATE provider_sync_states SET last_success_at=?,last_error=NULL,updated_at=? WHERE provider='lunaris'", now, now),
    sql(`UPDATE master_sync_runs SET status='succeeded',result=?3,summary=?4,stage='Finished',finished_at=?1,touched_at=?1,
      live_version=(SELECT version FROM provider_snapshots WHERE provider='lunaris' AND channel='stable' AND state='active' LIMIT 1),
      prerelease_version=(SELECT version FROM provider_snapshots WHERE provider='lunaris' AND channel='prerelease' AND state='active' LIMIT 1) WHERE id=?2`, now, id, result, summary)]);
}

export async function activate(
  db: MasterDB,
  id: string,
  update: Updated,
  url: string,
  prepared: Pick<Prepared, "stableVerification" | "prereleaseVerification">,
  assetChange: SyncChange | null = null,
) {
  const now = stamp(), { manifest, etag, lastModified } = update;
  const stable = `lunaris:${manifest.liveVersion}:${manifest.timestamp}`, preview = `lunaris:${manifest.prereleaseVersion}:${manifest.timestamp}:prerelease`;
  const commands = [
    guard(id),
    // Carry the debut across later snapshots before comparing and publishing.
    // The catalog version itself advances every patch for all characters.
    sql(`UPDATE ${stage} AS s SET data=json_set(s.data,'$.metadata.firstLiveVersion',c.metadata->>'firstLiveVersion')
      FROM characters c WHERE s.run_id=?1 AND s.kind='character' AND s.entity_id=c.id
      AND c.metadata->>'firstLiveVersion' IS NOT NULL`, id),
    ...deltas.map((delta) => summarize(delta,id)),
  ];
  if (assetChange) {
    commands.push(sql(`UPDATE master_sync_runs SET summary=(SELECT json_group_array(json(item)) FROM (
      SELECT value AS item FROM json_each(master_sync_runs.summary) UNION ALL SELECT ?2)) WHERE id=?1`, id, JSON.stringify(assetChange)));
  }
  for (const [snapshot, channel, version, placeholder, verification] of [
    [stable, "stable", manifest.liveVersion, 0, prepared.stableVerification],
    [preview, "prerelease", manifest.prereleaseVersion, 1, prepared.prereleaseVerification],
  ] as const) commands.push(sql(`INSERT INTO provider_snapshots(id,provider,channel,version,state,source_url,source_stamp,etag,last_modified,fetched_at,placeholder,payload,verification,created_at,activated_at)
    VALUES (?1,'lunaris',?2,?3,'active',?4,?5,?6,?7,?8,?9,?10,?11,?8,?8) ON CONFLICT(id) DO UPDATE SET
    state='active',etag=excluded.etag,last_modified=excluded.last_modified,fetched_at=excluded.fetched_at,payload=excluded.payload,verification=excluded.verification,activated_at=excluded.activated_at`,
    snapshot, channel, version, url, manifest.timestamp, etag, lastModified, now, placeholder, JSON.stringify(manifest), verification));
  const provenance = `?2,?3,CASE WHEN s.data->>'channel'='stable' THEN ?4 ELSE ?5 END,s.data->'metadata',?6,?6`;
  const updateSource = `source_stamp=excluded.source_stamp,source_url=excluded.source_url,source_snapshot_id=excluded.source_snapshot_id,updated_at=excluded.updated_at`;
  commands.push(
    sql(`INSERT INTO characters(id,name,release_state,version,asset_url,material_guide,source_stamp,source_url,source_snapshot_id,metadata,created_at,updated_at)
      SELECT s.entity_id,s.name,s.data->>'releaseState',s.data->>'version',s.data->>'assetUrl',s.data->'guide',${provenance} ${fromStage("character")}
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,release_state=excluded.release_state,version=excluded.version,asset_url=excluded.asset_url,
      material_guide=excluded.material_guide,metadata=json_patch(characters.metadata,excluded.metadata),${updateSource}`, id, manifest.timestamp, root, stable, preview, now),
    sql(`INSERT INTO weapons(id,name,rarity,weapon_type,asset_url,source_stamp,source_url,source_snapshot_id,metadata,created_at,updated_at)
      SELECT s.entity_id,s.name,s.data->>'rarity',s.data->>'weaponType',s.data->>'assetUrl',${provenance} ${fromStage("weapon")}
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,rarity=excluded.rarity,weapon_type=excluded.weapon_type,asset_url=excluded.asset_url,
      metadata=json_patch(weapons.metadata,excluded.metadata),${updateSource}`, id, manifest.timestamp, root, stable, preview, now),
    sql(`INSERT INTO materials(id,name,kind,source_stamp,source_url,source_snapshot_id,metadata,active,created_at,updated_at)
      SELECT s.entity_id,s.name,s.data->>'kind',?2,
        CASE WHEN s.data->>'channel'='prerelease' THEN ?5 ELSE ?3 END,
        CASE WHEN s.data->>'channel'='prerelease' THEN ?6 ELSE ?4 END,s.data->'metadata',1,?7,?7 ${fromStage("material")}
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,metadata=json_patch(materials.metadata,excluded.metadata),active=1,${updateSource}`,
      id, manifest.timestamp, `${root}/data/${manifest.liveVersion}/materiallist.json`, stable,
      `${root}/data/${manifest.prereleaseVersion}/materiallist.json`, preview, now),
    // Quantities come from the canonical curves. Compare the material mappings
    // used by the estimator before retiring the active provider snapshot.
    sql(`UPDATE ${stage} AS s SET data=json_set(s.data,'$.previousMappings',r.requirements->'mappings')
      FROM requirement_sets r
      WHERE s.run_id=?1 AND s.kind=r.entity_kind||'-cost' AND s.entity_id=r.entity_id
        AND r.active=1 AND r.source_snapshot_id IS NOT NULL
        AND r.requirements->'mappings' IS NOT s.data->'$.requirements.mappings'
        AND EXISTS (
          -- Ignore key order. Matching paths and values occur in both trees.
          SELECT 1 FROM (
            SELECT fullkey,type,atom FROM json_tree(r.requirements->'mappings')
            UNION ALL
            SELECT fullkey,type,atom FROM json_tree(s.data->'$.requirements.mappings')
          ) GROUP BY fullkey,type,atom HAVING count(*)=1
        )`,id),
    sql(`UPDATE requirement_sets AS r SET active=0,updated_at=?2 WHERE r.active=1 AND (
      EXISTS (SELECT 1 FROM ${stage} s WHERE s.run_id=?1 AND s.kind=r.entity_kind AND s.entity_id=r.entity_id)
      OR EXISTS (SELECT 1 FROM provider_snapshots p WHERE p.id=r.source_snapshot_id AND p.provider='lunaris' AND p.channel='prerelease'))`,id,now),
    sql(`INSERT INTO requirement_sets(id,entity_kind,entity_id,version,requirements,source_stamp,source_url,source_snapshot_id,change_marker,diff,active,created_at,updated_at)
      SELECT s.entity_id||':'||CASE WHEN s.data->>'channel'='prerelease' THEN ?3 ELSE ?2 END,
        CASE s.kind WHEN 'character-cost' THEN 'character' ELSE 'weapon' END,s.entity_id,s.data->>'version',
        s.data->'requirements',?4,?5,CASE WHEN s.data->>'channel'='prerelease' THEN ?3 ELSE ?2 END,
        CASE WHEN s.data->>'previousMappings' IS NOT NULL THEN 'materials-changed' END,
        s.data->'previousMappings',1,?6,?6 FROM ${stage} s WHERE s.run_id=?1 AND s.kind IN ('character-cost','weapon-cost')
      ON CONFLICT(id) DO UPDATE SET requirements=excluded.requirements,version=excluded.version,active=1,
        change_marker=coalesce(excluded.change_marker,requirement_sets.change_marker),
        diff=coalesce(excluded.diff,requirement_sets.diff),${updateSource}`,id,stable,preview,manifest.timestamp,root,now),
    sql(`UPDATE characters SET release_state='archived',updated_at=?2 WHERE release_state='prerelease' AND ${absent("character","characters.id")}`,id,now),
    sql(`UPDATE weapons SET metadata=json_set(metadata,'$.channel','archived'),updated_at=?2 WHERE metadata->>'channel'='prerelease' AND ${absent("weapon","weapons.id")}`,id,now),
    sql("UPDATE provider_snapshots SET state='archived' WHERE provider='lunaris' AND state='active' AND id NOT IN (?,?)",stable,preview),
    sql(`INSERT INTO provider_sync_states(provider,etag,last_modified,active_snapshot_id,last_success_at,last_error,updated_at) VALUES ('lunaris',?1,?2,?3,?4,NULL,?4)
      ON CONFLICT(provider) DO UPDATE SET etag=excluded.etag,last_modified=excluded.last_modified,active_snapshot_id=excluded.active_snapshot_id,last_success_at=excluded.last_success_at,last_error=NULL,updated_at=excluded.updated_at`,etag,lastModified,stable,now),
    sql("UPDATE queues SET revision=revision+1 WHERE EXISTS (SELECT 1 FROM master_sync_runs WHERE id=? AND json_array_length(summary)>0)",id),
    sql(`UPDATE master_sync_runs SET status='succeeded',result=CASE WHEN json_array_length(summary)>0 THEN 'updated' ELSE 'unchanged' END,
      stage='Finished',live_version=?1,prerelease_version=?2,finished_at=?3,touched_at=?3 WHERE id=?4`,manifest.liveVersion,manifest.prereleaseVersion,now,id),
    sql("DELETE FROM master_sync_stage WHERE run_id=?",id));
  await db.write(commands);
}
