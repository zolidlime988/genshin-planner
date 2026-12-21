import { describe, expect, it } from "vitest";
import { normalizeLunarisMaterialList } from "./lunaris";
import { weeklyMaterials } from "./weekly-monsters";

function catalog(input: Record<string, string | null>) {
  const materials = Object.fromEntries(Object.entries(input).map(([id, challenge]) => [id, {
    enName: `Material ${id}`, icon: `UI_ItemIcon_${id}`,
    enSources: challenge ? [`Lv. 70+ ${challenge} Challenge Reward`] : [],
  }]));
  return new Map(normalizeLunarisMaterialList(materials).map((row) => [row.stableId, row]));
}

describe("weekly encounter matching", () => {
  it("uses reward IDs across different display names and ignores shared challenge loot", () => {
    const wolf = { id: "29020101", name: "Lupus Boreas, Dominator of Wolves", icon: "UI_MonsterIcon_LupiBoreas" };
    const drops = weeklyMaterials([{ ...wolf, rewards: ["113006", "113007", "202", "104101", "113029"] }],
      catalog({ 113006: "Wolf of the North", 113007: null, 202: null, 104101: null, 113029: null }), new Set(["113007"]));
    expect(drops.map((d) => d.id)).toEqual(["113006", "113007"]);
    for (const drop of drops) expect(drop.source).toMatchObject({ sourceId: "monster:29020101", monster: wolf });
  });

  it("uses an exact challenge name for missing rewards, leaving ambiguous or partial matches pending", () => {
    const gate = { id: "29122000", name: "The Game Before the Gate", icon: "UI_MonsterIcon_GiantChess", rewards: [] };
    const a = { id: "30001", name: "New Boss", icon: "UI_MonsterIcon_First", rewards: ["503"] };
    const b = { ...a, id: "30002", icon: "UI_MonsterIcon_Second" };
    const drops = weeklyMaterials([gate, a, b],
      catalog({ 501: gate.name, 502: "The Game", 503: null, 504: a.name }), new Set(["503"]));
    expect(drops.map((d) => d.source?.kind === "weeklyBoss" ? d.source.sourceId : null))
      .toEqual(["monster:29122000", null, null, null]);
  });

  it("merges phases with identical portraits and names into one stable claim even when rewards move", () => {
    const phase = { name: "New Encounter", icon: "UI_MonsterIcon_Encounter" };
    const lower = { ...phase, id: "30001", rewards: ["501"] };
    const higher = { ...phase, id: "30002", rewards: ["502"] };
    const materials = catalog({ 501: null, 502: null, 503: phase.name });
    for (const bosses of [[higher, lower], [{ ...lower, rewards: [] }, { ...higher, rewards: ["501", "502"] }]]) {
      const drops = weeklyMaterials(bosses, materials, new Set(["501", "502"]));
      expect(drops).toHaveLength(3);
      for (const drop of drops) expect(drop.source).toMatchObject({ sourceId: "monster:30001" });
    }
  });
});
