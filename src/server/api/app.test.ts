import { describe, expect, it, vi } from "vitest";

import { syncTestDB } from "../../test/master-sync-fixtures";
import { launchSync, syncHistory } from "../master-sync/runs";
import { createApiApp, type ApiStore } from "./app";

const store: ApiStore = {
  sharedEliteSamples: async () => ({ runs: 0, threes: 0, fours: 0, gemRuns: 0, slivers: 0, fragments: 0, chunks: 0, gemstones: 0 }),
  materialGuide: async () => null,
  discoverCharacters: async () => ({}),
  planAction: async (_, command) => command,
  useMaterials: async (_, id, command) => ({ id, command }),
  taskCheck: async (_, check) => check,
  setDailyResin: async (_, input) => input,
  bootstrap: async (user) => ({ user, settings: { worldLevel: 8 }, plans: [], inventory: {}, queue: { mode: "automatic", ids: [] }, estimates: { expectedResin: 0 } }),
  catalogs: async () => ({ characters: [], weapons: [], materials: [] }),
  createPlan: async (user, plan) => ({ id: "plan-1", userId: user.id, ...plan }),
  updatePlan: async () => null,
  deletePlan: async () => null,
  putInventory: async () => ({}),
  putWeeklyInventory: async (_, input) => input,
  putQueue: async () => ({ mode: "automatic", ids: [] }),
  resetQueue: async () => ({ mode: "automatic", ids: [] }),
  saveEnkaPreview: async () => ({ id: "preview-1", ttlSeconds: 60 }),
  applyEnkaPreview: async () => [],
  estimates: async () => ({ expectedResin: 0 }),
  dataStatus: async () => ({ providers: [] }),
  updateSettings: async () => ({ worldLevel: 8 }),
};

const app = createApiApp({ store, identity: async () => ({ id: "user-a", displayName: "Demo", provider: "DEV", role: "user" }) });

describe("Task 3 API contracts", () => {
  it("returns a user-scoped bootstrap envelope", async () => {
    const response = await app.request("https://resin-runway.test/api/bootstrap");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ user: { id: "user-a" }, settings: { worldLevel: 8 } });
  });

  it("returns a precise Zod error before persisting an invalid plan", async () => {
    const response = await app.request("https://resin-runway.test/api/character-plans", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ characterId: "", current: {}, target: {} }),
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "VALIDATION_ERROR", issues: expect.any(Array) } });
  });

  it("exposes only the approved catalog path", async () => {
    expect((await app.request("https://resin-runway.test/api/catalog/characters")).status).toBe(200);
    expect((await app.request("https://resin-runway.test/api/catalogs")).status).toBe(404);
  });

  it("rejects oversized JSON before it reaches a mutation", async () => {
    const response = await app.request("https://resin-runway.test/api/settings", { method: "PATCH", headers: { "content-type": "application/json", "content-length": "65537" }, body: "{}" });
    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "PAYLOAD_TOO_LARGE" } });
  });

  it("accepts catalog-only plan creation with safe progression defaults", async () => {
    const response = await app.request("https://resin-runway.test/api/character-plans", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ characterId: "10000063" }) });
    expect(response.status).toBe(201);
  });

  it("accepts an element-qualified Traveler profile id", async () => {
    const response = await app.request("https://resin-runway.test/api/character-plans", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ characterId: "10000005_CRYO" }),
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ characterId: "10000005_CRYO" });
  });

  it("does not accept an unscoped request to add the entire catalog", async () => {
    const response = await app.request("https://resin-runway.test/api/character-plans/add-all", { method: "POST" });
    expect(response.status).toBe(404);
  });

  it("rejects a streamed body over 64 KiB even when content-length is absent", async () => {
    const response = await app.request("https://resin-runway.test/api/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ displayTimeZone: `Asia/${"x".repeat(70_000)}` }) });
    expect(response.status).toBe(413);
  });

  it("rejects a weapon target behind current progress", async () => {
    const response = await app.request("https://resin-runway.test/api/character-plans", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ characterId: "10000063", weapon: { weaponId: "13507", currentLevel: 80, currentAscension: 6, targetLevel: 70, targetAscension: 5, refinement: 1 } }) });
    expect(response.status).toBe(422);
  });
});

describe("Settings master sync endpoints", () => {
  it("requires identity and same-origin writes and assigns the manual trigger on the server", async () => {
    const {db,sqlite} = syncTestDB(), dispatch=vi.fn(() => Promise.resolve());
    const masterSync={history:(cursor: string | null)=>syncHistory(db,cursor),start:()=>launchSync(db,dispatch,"manual")};
    const denied=createApiApp({store,masterSync,identity:()=>Promise.reject(new Error("Access denied"))});
    const url="https://resin-runway.test/api/master-sync/runs";
    expect((await denied.request(url,{method:"POST"})).status).toBe(401);
    expect((await denied.request(url)).status).toBe(401);
    const signed=createApiApp({store,masterSync,identity:()=>Promise.resolve({id:"me",displayName:"Admin",provider:"DEV",role:"admin"})});
    expect((await signed.request(url,{method:"POST",headers:{origin:"https://other.example"}})).status).toBe(403);
    expect(dispatch).not.toHaveBeenCalled();
    const manual=await signed.request(url,{method:"POST",headers:{origin:"https://resin-runway.test"},body:'{"trigger":"scheduled"}'});
    expect(manual.status).toBe(202);
    await expect(manual.json()).resolves.toMatchObject({joined:false,run:{trigger:"manual",origin:"settings"}});
    expect((await signed.request(url,{method:"POST"})).status).toBe(200);
    const history=await signed.request(url); expect(history.headers.get("cache-control")).toBe("no-store");
    await expect(history.json()).resolves.toMatchObject({active:{status:"queued"},runs:[{trigger:"manual"}]});
    expect(dispatch).toHaveBeenCalledTimes(1); sqlite.close();
  });
});

it("returns not-found and rejects malformed character IDs on the read-only guide route",async()=>{
  expect((await app.request("https://resin-runway.test/api/catalog/characters/invalid/material-guide")).status).toBe(400);
  expect((await app.request("https://resin-runway.test/api/catalog/characters/99999999/material-guide")).status).toBe(404);
});
