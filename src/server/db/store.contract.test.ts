import { describe, expect, it } from "vitest";

import { alignRowsToOrder, catalogSource, enkaWeaponInstanceId, isSupportedWeaponRarity } from "./store";

describe("store safety contracts", () => {
  it("projects catalog provenance as the shared nested source view", () => {
    expect(catalogSource({
      sourceProvider: "lunaris",
      sourceChannel: "stable",
      version: "7.0.0",
      sourceUrl: "https://api.lunaris.moe/data/7.0.0",
      fetchedAt: "2026-08-13T00:00:00.000Z",
      etag: "fixture-etag",
      lastModified: null,
      verification: "verified",
      placeholder: 0,
    })).toEqual({
      provider: "lunaris",
      channel: "stable",
      version: "7.0.0",
      sourceUrl: "https://api.lunaris.moe/data/7.0.0",
      fetchedAt: "2026-08-13T00:00:00.000Z",
      etag: "fixture-etag",
      lastModified: null,
      verification: "verified",
      placeholder: false,
    });
  });

  it("fails closed for a catalog weapon without a playable rarity", () => {
    expect(isSupportedWeaponRarity(5)).toBe(true);
    expect(isSupportedWeaponRarity(0)).toBe(false);
    expect(isSupportedWeaponRarity(null)).toBe(false);
  });

  it("uses a deterministic Enka weapon instance id so retrying cannot duplicate it", () => {
    expect(enkaWeaponInstanceId("preview-1", "10000063", "13507")).toBe("enka:preview-1:10000063:13507");
  });

  it("projects bootstrap plans in the estimator's manual or recommended order", () => {
    const rows = [{ id: "shenhe" }, { id: "zhongli" }, { id: "fischl" }];
    expect(alignRowsToOrder(rows, ["zhongli", "shenhe", "fischl"]).map((row) => row.id)).toEqual(["zhongli", "shenhe", "fischl"]);
    expect(alignRowsToOrder(rows, ["fischl", "missing"]).map((row) => row.id)).toEqual(["fischl", "shenhe", "zhongli"]);
  });
});
