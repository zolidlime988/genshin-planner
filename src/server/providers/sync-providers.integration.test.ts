import { describe, expect, it } from "vitest";
import { lunarisFeed, syncTestDB } from "../../test/master-sync-fixtures";
import { claimRun, syncHistory } from "../master-sync/runs";
import { runMasterSync } from "../master-sync/runner";

describe("full Lunaris master synchronization", () => {
  it("flags material changes across snapshots and preserves them on a retry", async () => {
    const { db, sqlite } = syncTestDB(), feed = lunarisFeed();
    const sync = async () => {
      const { run } = await claimRun(db, "manual", "settings");
      await runMasterSync(db, run.id, { fetcher: feed.fetcher, force: true });
      return sqlite.prepare(`SELECT entity_id, change_marker, diff->>'weeklyMaterial' AS previous
        FROM requirement_sets WHERE active=1 AND change_marker IS NOT NULL`).all();
    };
    expect(await sync()).toEqual([]);
    sqlite.exec(`UPDATE requirement_sets SET requirements=json_set(json_remove(requirements,'$.mappings.mora'),
      '$.mappings.mora','mora','$.verification','older verification')
      WHERE entity_id='10000001';
      UPDATE requirement_sets SET requirements=json_set(requirements,'$.mappings.weeklyMaterial','old-weekly')
      WHERE entity_id='10000999';`);
    feed.state.stamp = "two";
    const changed = [{ entity_id: "10000999", change_marker: "materials-changed", previous: "old-weekly" }];
    expect(await sync()).toEqual(changed);
    expect(await sync()).toEqual(changed);
    sqlite.close();
  });

  it("activates both channels, reports real differences, protects personal state and skips unchanged downloads", async () => {
    const { db, sqlite } = syncTestDB(), feed = lunarisFeed();
    const run = async (force = false) => {
      const { run } = await claimRun(db,"manual","settings");
      await runMasterSync(db,run.id,{ fetcher: feed.fetcher, force });
      return (await syncHistory(db)).runs.find((r) => r.id === run.id)!;
    };
    const first = await run();
    expect(first).toMatchObject({ status:"succeeded",result:"updated",liveVersion:"7.0.0",prereleaseVersion:"7.0.50" });
    expect(first.summary).toEqual(expect.arrayContaining([
      { category:"Characters",action:"added",count:2,examples:["Prerelease Hero","Stable Hero"] },
      { category:"Weapons",action:"added",count:2,examples:["Prerelease Sword","Stable Sword"] },
      { category:"Character costs",action:"added",count:2,examples:["Prerelease Hero","Stable Hero"] },
      { category:"Weapon costs",action:"added",count:2,examples:["Prerelease Sword","Stable Sword"] }, expect.objectContaining({category:"Materials",action:"added"}),
    ]));
    const stable = "lunaris:7.0.0:one", preview = "lunaris:7.0.50:one:prerelease";
    expect(sqlite.prepare("SELECT source_snapshot_id s,release_state r FROM characters ORDER BY id").all()).toEqual([{s:stable,r:"released"},{s:preview,r:"prerelease"}]);
    expect(sqlite.prepare("SELECT source_snapshot_id s FROM weapons ORDER BY id").all()).toEqual([{s:stable},{s:preview}]);
    expect(sqlite.prepare("SELECT channel FROM provider_snapshots WHERE state='active' ORDER BY channel").all()).toEqual([{channel:"prerelease"},{channel:"stable"}]);
    expect(sqlite.prepare("SELECT source_snapshot_id s, entity_id e FROM requirement_sets WHERE active=1 ORDER BY entity_id").all()).toEqual([
      { s: stable, e: "10000001" }, { s: preview, e: "10000999" }, { s: stable, e: "11001" }, { s: preview, e: "11099" },
    ]);
    expect(sqlite.prepare("SELECT name, source_snapshot_id s, metadata->>'source' source FROM materials WHERE id='113095'").get()).toEqual({ name: "Material #113095", s: preview, source: null });
    sqlite.exec(`INSERT INTO users VALUES ('me','me@example.test','then','then');
      INSERT INTO queues(user_id,updated_at) VALUES ('me','then');
      INSERT INTO character_plans(id,user_id,character_id,current,target,created_at,updated_at) VALUES ('plan','me','10000001','{}','{}','then','then');
      INSERT INTO inventory VALUES ('me','mora','{"count":50}','then');
      UPDATE characters SET metadata=json_set(metadata,'$.enkaId','keep') WHERE id='10000001';`);
    // A 200 with the same validators and publication stamp is also a cheap no-op.
    feed.requests.length = 0;
    expect(await run()).toMatchObject({result:"unchanged",summary:[]}); expect(feed.requests).toEqual(["/data/version.json"]);
    feed.state.unchanged = true; feed.requests.length = 0;
    expect(await run()).toMatchObject({result:"unchanged",summary:[],liveVersion:"7.0.0",prereleaseVersion:"7.0.50"});
    expect(feed.validators.at(-1)).toBe("one"); expect(feed.requests).toEqual(["/data/version.json"]);
    feed.state.unchanged = false; feed.state.stamp = "two";
    expect(await run(true)).toMatchObject({result:"unchanged",summary:[]}); expect(feed.validators.at(-1)).toBe("");
    expect(sqlite.prepare("SELECT revision FROM queues").get()).toEqual({revision:0});
    feed.state.preview = false; feed.state.hero = "Traveler’s friend"; feed.state.invalidWeapon = true; feed.state.stamp = "three";
    const delta = await run();
    expect(delta.summary).toEqual(expect.arrayContaining([
      {category:"Characters",action:"updated",count:1,examples:["Traveler’s friend"]},
      {category:"Characters",action:"archived",count:1,examples:["Prerelease Hero"]},
      {category:"Weapons",action:"archived",count:1,examples:["Prerelease Sword"]},
      {category:"Weapon costs",action:"deactivated",count:1,examples:["Stable Sword"]},
    ]));
    expect(sqlite.prepare("SELECT metadata->>'enkaId' e FROM characters WHERE id='10000001'").get()).toEqual({e:"keep"});
    expect(sqlite.prepare("SELECT active FROM requirement_sets WHERE entity_kind='weapon' AND active=1").get()).toBeUndefined();
    expect(sqlite.prepare("SELECT active FROM requirement_sets WHERE entity_id='10000999' AND active=1").get()).toBeUndefined();
    expect(sqlite.prepare("SELECT revision FROM queues").get()).toEqual({revision:1});
    expect(sqlite.prepare("SELECT id,updated_at FROM character_plans").get()).toEqual({id:"plan",updated_at:"then"});
    expect(sqlite.prepare("SELECT amounts,updated_at FROM inventory").get()).toEqual({amounts:'{"count":50}',updated_at:"then"});
    expect(sqlite.prepare("SELECT count(*) n FROM master_sync_stage").get()).toEqual({n:0});
    sqlite.close();
  });

  it("deactivates only the fetched records that lost verification and leaves unrelated requirements active", async () => {
    const { db, sqlite } = syncTestDB(), feed = lunarisFeed();
    const go = async () => { const {run} = await claimRun(db,"manual","settings"); await runMasterSync(db,run.id,{fetcher:feed.fetcher,force:true}); };
    feed.state.secondHero = true; await go();
    sqlite.exec(`INSERT INTO requirement_sets(id,entity_kind,entity_id,version,requirements,source_stamp,source_url,active,created_at,updated_at)
      VALUES ('other-set','character','other','demo','{}','demo','demo',1,'then','then')`);
    feed.state.stamp="next"; feed.state.invalidSecond=true; feed.state.invalidWeapon=true; await go();
    expect(sqlite.prepare("SELECT entity_id FROM requirement_sets WHERE active=1 ORDER BY entity_id").all()).toEqual([{entity_id:"10000001"},{entity_id:"10000999"},{entity_id:"other"}]);
    expect(sqlite.prepare("SELECT metadata->>'placeholder' p FROM characters WHERE id='10000002'").get()).toEqual({p:1});
    expect((await syncHistory(db)).runs[0]?.summary).toContainEqual({category:"Character costs",action:"deactivated",count:1,examples:["Second Hero"]});
    sqlite.close();
  });

  it("keeps the last good snapshot for upstream, verification and atomic publication failures", async () => {
    const { db, sqlite } = syncTestDB(), feed = lunarisFeed();
    const go = async () => { const claim = await claimRun(db,"scheduled","cron"); return runMasterSync(db,claim.run.id,{fetcher:feed.fetcher,force:true}); };
    await go(); feed.state.stamp="two"; feed.state.fail=true;
    await expect(go()).rejects.toThrow("503"); feed.state.fail=false; feed.state.invalidChar=true;
    await expect(go()).rejects.toThrow("passed verification"); feed.state.invalidChar=false;
    sqlite.exec("CREATE TRIGGER fixture_failure BEFORE UPDATE OF name ON weapons BEGIN SELECT RAISE(ABORT,'fixture write failure'); END");
    feed.state.hero="Should roll back";
    await expect(go()).rejects.toThrow("fixture write failure");
    expect(sqlite.prepare("SELECT distinct source_snapshot_id s FROM characters WHERE release_state='released'").get()).toEqual({s:"lunaris:7.0.0:one"});
    expect(sqlite.prepare("SELECT name FROM characters WHERE id='10000001'").get()).toEqual({name:"Stable Hero"});
    expect(sqlite.prepare("SELECT count(*) n FROM provider_snapshots").get()).toEqual({n:2});
    expect(sqlite.prepare("SELECT count(*) n FROM master_sync_stage").get()).toEqual({n:0});
    const history = await syncHistory(db);
    expect(history.active).toBeNull(); expect(history.runs.filter((r) => r.status==="failed")).toHaveLength(3);
    expect(history.runs[0]).toMatchObject({result:"error",trigger:"scheduled",summary:[]});
    sqlite.close();
  });
});
