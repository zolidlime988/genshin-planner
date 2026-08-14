import { expect, test } from "vitest";

import { verifyPrereleaseAggregate } from "./prerelease";

test("verifies a prerelease aggregate only when reconstructed level costs match", () => {
  expect(verifyPrereleaseAggregate({ aggregate: { mora: 300, boss: 6 }, levels: [{ mora: 100, boss: 2 }, { mora: 200, boss: 4 }] })).toEqual({
    status: "verified",
    reconstructed: { mora: 300, boss: 6 },
  });
});

test("returns an explicit planning blocker when a prerelease aggregate mismatches", () => {
  expect(verifyPrereleaseAggregate({ aggregate: { mora: 301 }, levels: [{ mora: 100 }, { mora: 200 }] })).toEqual({
    status: "unverified",
    reconstructed: { mora: 300 },
    blocker: "Prerelease aggregate mismatch: mora expected 301, reconstructed 300",
  });
});

test("treats a field absent from reconstructed costs as an unverified mismatch", () => {
  expect(verifyPrereleaseAggregate({ aggregate: { mora: 300, crown: 1 }, levels: [{ mora: 300 }] }).status).toBe("unverified");
});
