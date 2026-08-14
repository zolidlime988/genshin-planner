import { describe, expect, it } from "vitest";

import { deactivateUnverifiedCharacterRequirementsSql, deactivateUnverifiedRequirementsSql } from "./sync-activation";

describe("provider activation safety", () => {
  it("deactivates the prior requirement set for every fetched stable character that did not verify", () => {
    const sql = deactivateUnverifiedCharacterRequirementsSql(["10000030", "10000063"], ["10000063"], "2026-08-13T00:00:00.000Z");

    expect(sql).toContain("entity_id IN ('10000030','10000063')");
    expect(sql).toContain("entity_id NOT IN ('10000063')");
    expect(sql).toContain("active=0");
  });

  it("applies the same fail-closed activation rule to released weapons", () => {
    const sql = deactivateUnverifiedRequirementsSql("weapon", ["14511", "13507"], ["14511"], "2026-08-13T00:00:00.000Z");
    expect(sql).toContain("entity_kind='weapon'");
    expect(sql).toContain("entity_id IN ('14511','13507')");
    expect(sql).toContain("entity_id NOT IN ('14511')");
  });
});
