import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { ADD_ALL_PLANS_SQL, addAllPlanBindings } from "./store";

describe("add-all plan persistence", () => {
  it("preserves existing plans and creates each missing character exactly once", () => {
    const database = new DatabaseSync(":memory:");
    database.exec(`
      CREATE TABLE characters (id TEXT PRIMARY KEY, name TEXT NOT NULL, release_state TEXT NOT NULL);
      CREATE TABLE character_plans (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        character_id TEXT NOT NULL,
        source TEXT NOT NULL,
        priority TEXT NOT NULL,
        role_label TEXT,
        intent_tier TEXT NOT NULL,
        target_weapon_instance_id TEXT,
        order_index INTEGER NOT NULL,
        current TEXT NOT NULL,
        target TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO characters VALUES ('1', 'Existing Hero', 'released');
      INSERT INTO characters VALUES ('2', 'New Hero', 'released');
      INSERT INTO characters VALUES ('3', 'Future Hero', 'prerelease');
      INSERT INTO characters VALUES ('4', 'Removed Hero', 'archived');
      INSERT INTO character_plans VALUES ('manual-1', 'user-a', '1', 'manual', 'Must', 'Main', 'build', NULL, 4, '{"level":80}', '{"level":90}', 'before', 'before');
    `);
    const statement = database.prepare(ADD_ALL_PLANS_SQL);

    const first = statement.run(...addAllPlanBindings("user-a", "2026-08-14T00:00:00.000Z"));
    const second = statement.run(...addAllPlanBindings("user-a", "2026-08-14T00:01:00.000Z"));
    const rows = database.prepare("SELECT id, character_id AS characterId, priority, role_label AS roleLabel, intent_tier AS intentTier, order_index AS orderIndex, current, target, updated_at AS updatedAt FROM character_plans WHERE user_id = 'user-a' ORDER BY order_index").all() as Array<Record<string, unknown>>;

    expect(first.changes).toBe(2);
    expect(second.changes).toBe(0);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ id: "manual-1", characterId: "1", priority: "Must", orderIndex: 4, updatedAt: "before" });
    expect(rows.slice(1)).toEqual([
      expect.objectContaining({ id: "bulk:user-a:3", characterId: "3", priority: "Later", roleLabel: "Wishlist", intentTier: "wishlist", orderIndex: 5, current: '{"level":1,"ascension":0,"talents":[1,1,1]}', target: '{"level":1,"ascension":0,"talents":[1,1,1]}' }),
      expect.objectContaining({ id: "bulk:user-a:2", characterId: "2", priority: "Later", roleLabel: "Wishlist", intentTier: "wishlist", orderIndex: 6, current: '{"level":1,"ascension":0,"talents":[1,1,1]}', target: '{"level":1,"ascension":0,"talents":[1,1,1]}' }),
    ]);
  });

  it("adds one Cryo Traveler profile instead of duplicating every elemental profile", () => {
    const database = new DatabaseSync(":memory:");
    database.exec(`
      CREATE TABLE characters (id TEXT PRIMARY KEY, name TEXT NOT NULL, release_state TEXT NOT NULL);
      CREATE TABLE character_plans (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, character_id TEXT NOT NULL, source TEXT NOT NULL,
        priority TEXT NOT NULL, role_label TEXT, intent_tier TEXT NOT NULL, target_weapon_instance_id TEXT,
        order_index INTEGER NOT NULL, current TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      INSERT INTO characters VALUES ('10000134', 'Traveler', 'released');
      INSERT INTO characters VALUES ('10000005_ANEMO', 'Traveler · Anemo', 'released');
      INSERT INTO characters VALUES ('10000005_CRYO', 'Traveler · Cryo', 'released');
      INSERT INTO characters VALUES ('10000005_GEO', 'Traveler · Geo', 'released');
      INSERT INTO characters VALUES ('10000063', 'Shenhe', 'released');
    `);

    const result = database.prepare(ADD_ALL_PLANS_SQL).run(...addAllPlanBindings("user-a", "2026-08-14T00:00:00.000Z"));
    const ids = database.prepare("SELECT character_id AS characterId FROM character_plans ORDER BY character_id").all() as Array<{ characterId: string }>;

    expect(result.changes).toBe(2);
    expect(ids.map((row) => row.characterId)).toEqual(["10000005_CRYO", "10000063"]);
  });
});
