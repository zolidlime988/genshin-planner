import { describe, expect, it } from "vitest";

import { applyEnkaPreview, normalizeEnkaPreview, normalizeOfficialEnkaPreview } from "./enka";

describe("Enka adapter", () => {
  it("subtracts constellation talent bonuses from the normalized showcase", () => {
    const result = normalizeEnkaPreview({
      uid: "800000001",
      characters: [{ characterId: 10000063, level: 90, ascension: 6, talents: [10, 13, 9], constellationBonuses: [0, 3, 0] }],
    });

    expect(result.characters[0]?.talents).toEqual([10, 10, 9]);
  });

  it("uses the official response shape and review-blocks unmapped talent ids", () => {
    const response = { uid: "800000001", ttl: 60, playerInfo: {}, avatarInfoList: [{ avatarId: 10000063, propMap: { "4001": { ival: "90" }, "1002": { ival: "6" } }, skillLevelMap: { normal: 10, skill: 13, burst: 9 }, proudSkillExtraLevelMap: { skill: 3 }, equipList: [{ itemId: 13512, weapon: { level: 90, promoteLevel: 6, affixMap: { "1": 1 } }, flat: { icon: "weapon.webp", rankLevel: 5 } }] }] };
    const accepted = normalizeOfficialEnkaPreview(response, "800000001", (_id, skills, bonus) => [skills.normal!, skills.skill! - bonus.skill!, skills.burst!]);
    expect(accepted.preview.characters[0]).toMatchObject({ characterId: "10000063", talents: [10, 10, 9] });
    expect(accepted.weapons[0]).toMatchObject({ itemId: "13512", refinement: 2 });
    expect(normalizeOfficialEnkaPreview(response, "800000001", () => null).reviewBlockedCharacterIds).toEqual(["10000063"]);
  });

  it("requires explicit selection for a manual plan and keeps its target and priority", () => {
    const existing = [{ id: "plan-1", characterId: "10000063", source: "manual" as const, priority: "Must", target: { level: 90 } }];
    const preview = { uid: "800000001", characters: [{ characterId: "10000063", level: 80, ascension: 5, talents: [8, 8, 8] as const }] };

    expect(() => applyEnkaPreview(existing, preview, [])).toThrow("explicit selection");
    expect(applyEnkaPreview(existing, preview, ["plan-1"])).toEqual([
      expect.objectContaining({ id: "plan-1", priority: "Must", target: { level: 90 }, current: { level: 80, ascension: 5, talents: [8, 8, 8] } }),
    ]);
  });
});
