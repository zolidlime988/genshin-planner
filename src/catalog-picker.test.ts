import { expect, it } from "vitest";
import { catalogCharacters, type CatalogCharacter } from "./presentation";

const character = (id: string, releaseState: CatalogCharacter["releaseState"] = "released"): CatalogCharacter => ({
  id, name: id, version: "7.2.0", releaseVersion: null, assetUrl: null, releaseState,
  source: { provider: null, version: "7.2.0", channel: null, fetchedAt: null, etag: null, lastModified: null, verification: null, placeholder: null, sourceUrl: "local-demo" },
});

it("offers one Cryo Traveler and named prereleases without archived characters in the plan picker", () => {
  const choices = catalogCharacters([
    character("10000134"), character("10000135"), character("10000005_GEO"),
    character("10000005_CRYO"), character("10000007_CRYO"), character("10000063"), character("99990001", "prerelease"), character("99990002", "archived"),
  ]);
  expect(choices.map((c) => c.id)).toEqual(["10000005_CRYO", "10000063", "99990001"]);
});
