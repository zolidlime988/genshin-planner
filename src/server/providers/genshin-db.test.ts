import { describe, expect, it } from "vitest";
import { normalizeGenshinDbCharacter, normalizeGenshinDbMaterial } from "./genshin-db";

describe("genshin-db adapter", () => {
  it("normalizes the v5 character costs response", () => {
    expect(normalizeGenshinDbCharacter([{ id: 10000063, name: "Shenhe", version: "2.4", costs: { ascend1: [{ id: "shivada", name: "Shivada Jade Sliver", count: 1 }] }, images: { filename_icon: "shenhe.png" } }])).toMatchObject({ id: "10000063", name: "Shenhe", costs: { ascend1: [{ id: "shivada", count: 1 }] } });
  });

  it("normalizes released domain weekdays for a material name lookup", () => {
    expect(normalizeGenshinDbMaterial({
      id: 104320,
      name: "Teachings of Transience",
      dropDomainName: "Domain of Mastery: Reign of Violet",
      daysOfWeek: ["Monday", "Thursday", "Sunday"],
    })).toEqual({
      id: "104320",
      name: "Teachings of Transience",
      dropDomainName: "Domain of Mastery: Reign of Violet",
      weekdays: [1, 4, 0],
    });
  });
});
