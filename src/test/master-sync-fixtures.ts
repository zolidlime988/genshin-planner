import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { type MasterDB, type Command, type Value } from "../server/master-sync/db";
import type { FetchLike } from "../server/providers/lunaris";

export function syncTestDB() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("drizzle").filter((n) => n.endsWith(".sql")).sort()) sqlite.exec(readFileSync("drizzle/"+file, "utf8"));
  const query = (c: Command) => {
    let next = 0; const args: Value[] = [];
    const q = c.sql.replace(/\?(\d*)/g, (_, n: string) => { args.push(c.values[n ? Number(n)-1 : next++]!); return "?"; });
    return sqlite.prepare(q).all(...args);
  };
  const db: MasterDB = {
    rows: <T>(c: Command) => Promise.resolve().then(() => query(c) as T[]),
    write: (commands) => Promise.resolve().then(() => {
      sqlite.exec("BEGIN");
      try { commands.forEach(query); sqlite.exec("COMMIT"); }
      catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    }),
  };
  return { db, sqlite };
}

export function lunarisFeed() {
  const state = { stamp: "one", version: "7.0.50", preview: true, promoted: false, unchanged: false,
    fail: false, invalidWeapon: false, hero: "Stable Hero", invalidChar: false, secondHero: false, invalidSecond: false };
  const requests: string[] = [], validators: string[] = [];
  const json = (data: unknown, extra?: HeadersInit) => Response.json(data, extra ? { headers: extra } : {});
  const fetcher: FetchLike = (input, init) => Promise.resolve().then(() => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url); requests.push(url.pathname);
    const beta = url.pathname.includes(state.version);
    if (url.pathname.endsWith("/version.json")) {
      validators.push(new Headers(init?.headers).get("if-none-match") ?? "");
      return state.unchanged ? new Response(null, { status: 304 }) : json({ timestamp: state.stamp, version: state.version,
        versions: [state.version.replace(/\.\d+$/, ".0"), state.version] },{ etag: state.stamp });
    }
    if (url.pathname.endsWith("charlist.json")) return json({ "10000001": { name: state.hero }, ...(state.secondHero ? { "10000002": { name: "Second Hero" } } : {}), ...((beta && state.preview) || state.promoted ? { "10000999": { name: "Prerelease Hero" } } : {}) });
    if (url.pathname.endsWith("weaponlist.json")) return json({ "11001": { name: "Stable Sword", rarity: 5, weaponType: "sword" }, ...(beta && state.preview ? { "11099": { name: "Prerelease Sword", rarity: 5 } } : {}) });
    if (url.pathname.endsWith("monsterlist.json")) return json({
      "29030101": { subType: "CODEX_SUBTYPE_BOSS", enName: "Childe", icon: "UI_MonsterIcon_Tartaglia" },
      ...(state.promoted && { "29170101": { subType: "CODEX_SUBTYPE_BOSS",
        enName: "Matrix of Eternally Transcendent Algorithms", icon: "UI_MonsterIcon_Metatron" } }),
    });
    if (url.pathname.endsWith("/monster/29030101.json")) return json({
      subType: "CODEX_SUBTYPE_BOSS", icon: "UI_MonsterIcon_Tartaglia", rewards: [113],
    });
    if (url.pathname.endsWith("/monster/29170101.json")) return json({
      subType: "CODEX_SUBTYPE_BOSS", icon: "UI_MonsterIcon_Metatron", rewards: [113094, 113095, 113096],
    });
    if (url.pathname.includes("/char/")) {
      if (state.fail) return new Response(null,{status:503});
      return json(state.invalidChar || (state.invalidSecond && url.pathname.endsWith("/10000002.json")) ? {} : { ascension: { "202": 7049900, exp:{104003:418}, elemental: { 101:1,102:9,103:9,104:6 }, elitemonster:{105:46}, speciality:{106:168}, worldmonster:{107:18,108:30,109:36} },
        skills: { leveling:{ worldmonster:{107:18,108:66,109:93}, books:{110:9,111:63,112:114}, weekly:beta || (state.promoted && url.pathname.endsWith("/10000999.json")) ? {113095:18} : {113:18}, crown:3 } } });
    }
    if (url.pathname.includes("/weapon/")) return json(state.invalidWeapon ? {} : { ascension: Object.entries(
      { 202:225000,11001:5,11002:14,11003:14,11004:6,12001:23,12002:27,12003:41,13001:15,13002:23,13003:27 }
    ).map(([id,count]) => ({ icon:"UI_ItemIcon_"+id, count })) });
    if (url.pathname.endsWith("materiallist.json")) return json(Object.fromEntries([101,102,103,104,105,106,107,108,109,110,111,112,113,202,104003,104319,11001,12001,13001,...(beta || state.promoted ? [113095] : [])].map((id) => [id,{ name: id === 113095 && !state.promoted ? "???" : (beta ? "Preview material " : "Material ")+id,icon:"UI_ItemIcon_"+id,qualityType:"QUALITY_BLUE" }])));
    if (url.pathname.endsWith("/characters") && url.searchParams.get("query") === "Prerelease Hero") return new Response(null);
    if (url.pathname.endsWith("/characters")) return json({ id:"10000001", name:state.hero });
    if (url.pathname.endsWith("/materials")) return json({ id:"1",name:"Material",daysOfWeek:["Monday","Thursday"] });
    throw new Error("Unexpected fixture request "+url.pathname);
  });
  return { state, fetcher, requests, validators };
}
