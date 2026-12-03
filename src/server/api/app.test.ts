import { describe, expect, it } from "vitest";

import { createApiApp, type ApiStore } from "./app";

const store: ApiStore = {
  discoverCharacters: async () => ({}),
  planAction: async (_, command) => command,
  taskCheck: async (_, check) => check,
  bootstrap: async (user) => ({ user, settings: { worldLevel: 8 }, plans: [], inventory: {}, queue: { mode: "automatic", ids: [] }, estimates: { expectedResin: 0 } }),
  catalogs: async () => ({ characters: [], weapons: [], materials: [] }),
  createPlan: async (user, plan) => ({ id: "plan-1", userId: user.id, ...plan }),
  createAllPlans: async () => ({ createdCount: 2, skippedCount: 1 }),
  updatePlan: async () => null,
  deletePlan: async () => null,
  putInventory: async () => ({}),
  putQueue: async () => ({ mode: "automatic", ids: [] }),
  resetQueue: async () => ({ mode: "automatic", ids: [] }),
  saveEnkaPreview: async () => ({ id: "preview-1", ttlSeconds: 60 }),
  applyEnkaPreview: async () => [],
  estimates: async () => ({ expectedResin: 0 }),
  dataStatus: async () => ({ providers: [] }),
  updateSettings: async () => ({ worldLevel: 8 }),
};

const app = createApiApp({ store, identity: async () => ({ id: "user-a", email: "demo@resin.runway" }) });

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

  it("adds every missing catalog character through one idempotent mutation", async () => {
    const response = await app.request("https://resin-runway.test/api/character-plans/add-all", { method: "POST" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ createdCount: 2, skippedCount: 1 });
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
