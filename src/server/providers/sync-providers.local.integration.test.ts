import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const capture = vi.hoisted(() => ({ calls: [] as string[][], sql: "" }));

vi.mock("node:child_process", () => {
  const execFileSync = vi.fn((_command: string, args: string[]) => {
    capture.calls.push(args);
    return args.includes("--json") ? JSON.stringify([{ results: [] }]) : "";
  });
  return { default: { execFileSync }, execFileSync };
});

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const writeFileSync = (_path: string, data: string) => { capture.sql = data; };
  return { ...actual, default: { ...actual, writeFileSync }, writeFileSync };
});

vi.mock("./genshin-db", () => ({
  fetchGenshinDbCharacter: vi.fn().mockResolvedValue({ name: "Stable Hero" }),
  fetchGenshinDbMaterial: vi.fn().mockResolvedValue({ id: "book", name: "Book", dropDomainName: "Domain", weekdays: [1, 4] }),
}));

vi.mock("./lunaris", () => ({
  extractLunarisCharacterCosts: vi.fn().mockReturnValue({
    mora: 7_049_900,
    crown: 3,
    gem: { gem: 6 },
    boss: { boss: 46 },
    specialty: { specialty: 168 },
    enemy: { enemy: 36 },
    books: { book: 114 },
    weekly: { weekly: 18 },
  }),
  extractLunarisWeaponCosts: vi.fn().mockReturnValue({ mora: 225_000, domain: { domain: 6 }, elite: { elite: 41 }, enemy: { enemy: 27 } }),
  fetchLunarisMaterialList: vi.fn().mockResolvedValue([
    { stableId: "gem", name: "Gem", icon: "UI_ItemIcon_gem", assetUrl: null, type: "MATERIAL", qualityType: "QUALITY_GREEN" },
    { stableId: "boss", name: "Boss", icon: "UI_ItemIcon_boss", assetUrl: null, type: "MATERIAL", qualityType: "QUALITY_PURPLE" },
    { stableId: "specialty", name: "Specialty", icon: "UI_ItemIcon_specialty", assetUrl: null, type: "MATERIAL", qualityType: "QUALITY_GREEN" },
    { stableId: "enemy", name: "Enemy", icon: "UI_ItemIcon_enemy", assetUrl: null, type: "MATERIAL", qualityType: "QUALITY_GREEN" },
    { stableId: "book", name: "Book", icon: "UI_ItemIcon_book", assetUrl: null, type: "MATERIAL", qualityType: "QUALITY_GREEN" },
    { stableId: "weekly", name: "Weekly", icon: "UI_ItemIcon_weekly", assetUrl: null, type: "MATERIAL", qualityType: "QUALITY_PURPLE" },
    { stableId: "domain", name: "Domain", icon: "UI_ItemIcon_domain", assetUrl: null, type: "MATERIAL", qualityType: "QUALITY_GREEN" },
    { stableId: "elite", name: "Elite", icon: "UI_ItemIcon_elite", assetUrl: null, type: "MATERIAL", qualityType: "QUALITY_GREEN" },
  ]),
  fetchLunarisCatalogLists: vi.fn()
    .mockResolvedValueOnce({
      characters: [{ stableId: "10000001", name: "Stable Hero", version: "7.0.0", assetUrl: null, rarity: null, weaponType: null }],
      weapons: [{ stableId: "11101", name: "Stable Sword", version: "7.0.0", assetUrl: null, rarity: 5, weaponType: "WEAPON_SWORD_ONE_HAND" }],
    })
    .mockResolvedValueOnce({
      characters: [
        { stableId: "10000001", name: "Stable Hero", version: "7.0.0", assetUrl: null, rarity: null, weaponType: null },
        { stableId: "10000999", name: "Prerelease Hero", version: "7.0.50", assetUrl: null, rarity: null, weaponType: null },
      ],
      weapons: [
        { stableId: "11101", name: "Stable Sword", version: "7.0.0", assetUrl: null, rarity: 5, weaponType: "WEAPON_SWORD_ONE_HAND" },
        { stableId: "11999", name: "Prerelease Sword", version: "7.0.50", assetUrl: null, rarity: 5, weaponType: "WEAPON_SWORD_ONE_HAND" },
      ],
    }),
  fetchLunarisManifest: vi.fn().mockResolvedValue({
    status: "changed",
    manifest: { timestamp: "manifest-fixture", liveVersion: "7.0.0", prereleaseVersion: "7.0.50", versions: ["7.0.0", "7.0.50"] },
    etag: "fixture-etag",
    lastModified: "Thu, 13 Aug 2026 00:00:00 GMT",
  }),
  verifyLunarisProgressionTotals: vi.fn().mockReturnValue(true),
  verifyLunarisWeaponProgressionTotals: vi.fn().mockReturnValue(true),
}));

describe("local provider catalog hydration", () => {
  const priorArgv = process.argv;
  const priorDatabaseId = process.env.D1_DATABASE_ID;
  const priorDryRun = process.env.SYNC_DRY_RUN;
  const priorExitCode = process.exitCode;

  beforeEach(() => {
    capture.calls = [];
    capture.sql = "";
    process.argv = [...priorArgv, "--local"];
    delete process.env.D1_DATABASE_ID;
    process.env.SYNC_DRY_RUN = "false";
    process.exitCode = undefined;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ detail: true }), { status: 200 }))));
  });

  afterEach(() => {
    process.argv = priorArgv;
    if (priorDatabaseId === undefined) delete process.env.D1_DATABASE_ID;
    else process.env.D1_DATABASE_ID = priorDatabaseId;
    if (priorDryRun === undefined) delete process.env.SYNC_DRY_RUN;
    else process.env.SYNC_DRY_RUN = priorDryRun;
    process.exitCode = priorExitCode;
    vi.unstubAllGlobals();
  });

  it("writes verified canonical requirements and materials to local D1", async () => {
    await import("../../../scripts/sync-providers");

    expect(process.exitCode).not.toBe(1);
    expect(capture.calls.length).toBeGreaterThan(0);
    for (const args of capture.calls) {
      expect(args).toContain("RESIN_DB");
      expect(args).toContain("--local");
      expect(args).not.toContain("--remote");
    }
    expect(capture.sql).toContain("Stable Hero");
    expect(capture.sql).toContain("Prerelease Hero");
    expect(capture.sql).not.toMatch(/\bBEGIN\b/);
    expect(capture.sql).not.toMatch(/\bCOMMIT\b/);
    expect(capture.sql).toContain("UPDATE requirement_sets SET active=0");
    expect(capture.sql).toContain("verified-provider-match");
    expect(capture.sql).toContain('"characterXp":"character-xp"');
    expect(capture.sql).toContain('"weaponXp":"weapon-xp"');
    expect(capture.sql).not.toContain('"characterXp":"104001"');
  });
});
