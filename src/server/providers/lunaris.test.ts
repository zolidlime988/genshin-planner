import { describe, expect, it } from "vitest";

import {
  extractLunarisCharacterCosts,
  extractLunarisWeaponCosts,
  normalizeLunarisCatalogList,
  normalizeLunarisManifest,
  normalizeLunarisMaterialList,
  parseLunarisVersionManifest,
  reconstructLunarisPrereleaseCosts,
  verifyLunarisProgressionTotals,
  verifyLunarisWeaponProgressionTotals,
} from "./lunaris";

describe("normalizeLunarisManifest", () => {
  it("uses major.minor.0 for released versions and preserves prerelease versions", () => {
    const result = normalizeLunarisManifest([
      { id: 100001, name: "Shenhe", version: "5.7.2", prerelease: false },
      { id: 100002, name: "Vesna", version: "6.0.0-beta.3", prerelease: true },
    ]);

    expect(result).toEqual([
      { stableId: "100001", name: "Shenhe", version: "5.7.0", releaseState: "released" },
      { stableId: "100002", name: "Vesna", version: "6.0.0-beta.3", releaseState: "prerelease" },
    ]);
  });
});

it("normalizes provider icon keys and fails closed on aggregate drift", () => {
  expect(normalizeLunarisCatalogList({ "13507": { enName: "Calamity Queller", weaponIcon: "UI_EquipIcon_Pole_Calamity" } }, "7.0.0", "weapon")[0]?.assetUrl).toContain("/weaponicon/UI_EquipIcon_Pole_Calamity.webp");
  const costs = extractLunarisCharacterCosts({ ascension: { mora: 420000, elemental: { a: 1 }, elitemonster: { b: 1 }, speciality: { c: 1 }, worldmonster: { d: 1 } }, skills: { leveling: { books: { e: 1 }, weekly: { f: 1 }, crown: 3 } } });
  expect(costs).not.toBeNull();
  expect(verifyLunarisProgressionTotals(costs!)).toBe(false);
});

it("maps character card image names to the provider's real avatar-icon asset", () => {
  expect(normalizeLunarisCatalogList({ "10000121": { enName: "Aino", CardImg: "UI_Gacha_AvatarIcon_Aino" } }, "7.0.0")[0]?.assetUrl).toBe(
    "https://api.lunaris.moe/data/assets/avataricon/UI_AvatarIcon_Aino.webp",
  );
});

it("extracts the real numeric Mora and crown map fields", () => {
  expect(extractLunarisCharacterCosts({ ascension: { "202": 7049900, elemental: {}, elitemonster: {}, speciality: {}, worldmonster: {} }, skills: { leveling: { books: {}, weekly: {}, crown: { "104319": 3 } } } })).toMatchObject({ mora: 7049900, crown: 3 });
});

it("accepts the documented released-detail level-90 Mora rounding adjustment only", () => {
  const character = extractLunarisCharacterCosts({ ascension: { "202": 7049900, elemental: { a: 1, b: 9, c: 9, d: 6 }, elitemonster: { e: 46 }, speciality: { f: 168 }, worldmonster: { g: 18, h: 30, i: 36 } }, skills: { leveling: { books: { j: 9, k: 63, l: 114 }, weekly: { m: 18 }, crown: { "104319": 3 } } } });
  expect(verifyLunarisProgressionTotals(character!)).toBe(true);
});

it("can verify released material groups while recording incompatible provider Mora", () => {
  const costs = extractLunarisCharacterCosts({ ascension: { "202": 1, elemental: { a: 1, b: 9, c: 9, d: 6 }, elitemonster: { e: 46 }, speciality: { f: 168 }, worldmonster: { g: 18, h: 30, i: 36 } }, skills: { leveling: { books: { j: 9, k: 63, l: 114 }, weekly: { m: 18 }, crown: { "104319": 3 } } } })!;
  expect(verifyLunarisProgressionTotals(costs)).toBe(false);
  expect(verifyLunarisProgressionTotals(costs, { ignoreMora: true })).toBe(true);
});

it("reconstructs the Lunaris Anastasya preview total and rejects the same sum with swapped grades", () => {
  const costs = extractLunarisCharacterCosts({ ascension: {
    "202": 7_049_900, elemental: {104161:1,104162:9,104163:9,104164:6}, elitemonster: {113093:46},
    speciality: {101273:168}, worldmonster: {112149:18,112150:30,112151:36},
  }, skills: { leveling: { books: {104365:9,104366:63,104367:114}, weekly: {113095:18},
    worldmonster: {112149:18,112150:66,112151:93}, crown: {104319:3} } } })!;
  expect(reconstructLunarisPrereleaseCosts(costs)?.aggregate).toMatchObject({ "boss:113093":46, "weekly:113095":18, "books:104367":114 });
  expect(reconstructLunarisPrereleaseCosts({ ...costs, books: {104365:63,104366:9,104367:114} })).toBeNull();
  expect(reconstructLunarisPrereleaseCosts({ ...costs, books: {104365:9,104366:63,104369:114} })).toBeNull();
});

it("uses real list-map numeric keys as stable ids", () => {
  expect(normalizeLunarisCatalogList({ "10000063": { name: "Shenhe", icon: "avatar.webp" }, invalid: { name: "ignore" } }, "7.0.0")).toEqual([
    { stableId: "10000063", name: "Shenhe", version: "7.0.0", assetUrl: "https://api.lunaris.moe/data/assets/avataricon/avatar.webp", rarity: null, weaponType: null },
  ]);
});

it("keeps element-qualified Traveler profiles and gives each one a distinct catalog name", () => {
  expect(normalizeLunarisCatalogList({
    "10000134": { enName: "Traveler", element: "Unknown", CardImg: "UI_Gacha_AvatarIcon_PlayerBoy" },
    "10000005_CRYO": { enName: "Traveler", element: "Cryo", CardImg: "UI_Gacha_AvatarIcon_PlayerBoy" },
    "10000005_ANEMO": { enName: "Traveler", element: "Anemo", CardImg: "UI_Gacha_AvatarIcon_PlayerBoy" },
    "not-a-character": { enName: "Ignore me" },
  }, "7.0.0")).toEqual(expect.arrayContaining([
    expect.objectContaining({ stableId: "10000005_CRYO", name: "Traveler · Cryo" }),
    expect.objectContaining({ stableId: "10000005_ANEMO", name: "Traveler · Anemo" }),
  ]));
});

it("keeps a verified playable weapon rarity and type from the list payload", () => {
  expect(normalizeLunarisCatalogList({ "13507": { enName: "Calamity Queller", weaponIcon: "UI_EquipIcon_Pole_Santika", qualityType: "QUALITY_ORANGE", weaponType: "WEAPON_POLE" } }, "7.0.0", "weapon")[0]).toMatchObject({ rarity: 5, weaponType: "WEAPON_POLE" });
});

it("normalizes only numeric material-list entries with provider names and real item assets", () => {
  expect(normalizeLunarisMaterialList({
    "104320": { enName: "Teachings of Transience", icon: "UI_ItemIcon_104320", type: "MATERIAL_AVATAR_MATERIAL", qualityType: "QUALITY_GREEN" },
    invalid: { enName: "Ignore me", icon: "UI_ItemIcon_Invalid" },
  })).toEqual([{
    stableId: "104320",
    name: "Teachings of Transience",
    icon: "UI_ItemIcon_104320",
    assetUrl: "https://enka.network/ui/UI_ItemIcon_104320.png",
    type: "MATERIAL_AVATAR_MATERIAL",
    qualityType: "QUALITY_GREEN",
  }]);
});

it("extracts and verifies a released five-star weapon's exact canonical material groups", () => {
  const costs = extractLunarisWeaponCosts({ ascension: [
    { count: 15, icon: "UI_ItemIcon_112059" }, { count: 23, icon: "UI_ItemIcon_112060" }, { count: 27, icon: "UI_ItemIcon_112061" },
    { count: 23, icon: "UI_ItemIcon_112071" }, { count: 27, icon: "UI_ItemIcon_112072" }, { count: 41, icon: "UI_ItemIcon_112073" },
    { count: 5, icon: "UI_ItemIcon_114041" }, { count: 14, icon: "UI_ItemIcon_114042" }, { count: 14, icon: "UI_ItemIcon_114043" }, { count: 6, icon: "UI_ItemIcon_114044" },
    { count: 225_000, icon: "UI_ItemIcon_202" },
  ] }, 5);

  expect(costs).toMatchObject({
    mora: 225_000,
    enemy: { "112059": 15, "112060": 23, "112061": 27 },
    elite: { "112071": 23, "112072": 27, "112073": 41 },
    domain: { "114041": 5, "114042": 14, "114043": 14, "114044": 6 },
  });
  expect(verifyLunarisWeaponProgressionTotals(costs!, 5)).toBe(true);
  expect(extractLunarisWeaponCosts({ ascension: [{ count: 99, icon: "UI_ItemIcon_114041" }] }, 5)).toBeNull();
});

it("distinguishes the adjacent common and elite drop families for Torrents of Spring", () => {
  const ascension = Object.entries({ 112149:15,112150:23,112151:27,112152:23,112153:27,112154:41,
    114085:5,114086:14,114087:14,114088:6,202:225000 }).map(([id, count]) => ({ icon: `UI_ItemIcon_${id}`, count }));
  expect(extractLunarisWeaponCosts({ ascension }, 5)).toMatchObject({
    enemy: {112149:15,112150:23,112151:27}, elite: {112152:23,112153:27,112154:41},
  });
});

describe("parseLunarisVersionManifest", () => {
  it("derives the live stable channel from a version.json document", () => {
    expect(parseLunarisVersionManifest({ timestamp: "fixture", version: "7.0.50", versions: ["7.0.0", "7.0.50"] })).toEqual({
      timestamp: "fixture", liveVersion: "7.0.0", prereleaseVersion: "7.0.50", versions: ["7.0.0", "7.0.50"],
    });
  });
});
