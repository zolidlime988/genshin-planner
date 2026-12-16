import { expect, it } from "vitest";
import { characterReleaseVersion, debutMetadata } from "./character-release-versions";

it("identifies the 7.3 debuts independently of the current snapshot and plan status", () => {
  for (const id of ["10000149", "10000147"]) {
    expect(characterReleaseVersion(id, "prerelease")).toBeNull();
    expect(characterReleaseVersion(id, "released", "7.4.0")).toBe("7.3");
    expect(characterReleaseVersion(id, "archived")).toBeNull();
  }
  expect(characterReleaseVersion("10000137", "released", "7.3.0")).toBe("7.2");
});

it("uses the first stable catalog for new IDs and never treats a beta version as a debut", () => {
  const id = "10000999";
  const first = debutMetadata(id, "7.10.0");
  expect(characterReleaseVersion(id, "released", first.firstLiveVersion)).toBe("7.10");
  expect(characterReleaseVersion(id, "released", "7.9.54")).toBeNull();
  expect(characterReleaseVersion(id, "released")).toBeNull();
});
