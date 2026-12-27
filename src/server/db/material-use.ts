import { HTTPException } from "hono/http-exception";

import { previewMaterialUse } from "../../domain/inventory";
import type { BootstrapResponse } from "../../shared/api";
import type { MaterialInventory } from "../../shared/inventory";
import { characterChanged, legalProgressionPoint, talentCap } from "../../shared/material-use";
import { characterPlanSchema, weaponDeltaSchema } from "../../shared/progression";
import type { ApiStore } from "../api/app";
import type { AuthenticatedUser } from "../auth";
import { preparePlan, type EstimateBootstrapInput, type EstimatesView } from "../estimation";
import { writeChanges } from "./plan-actions";

type Load = (user: AuthenticatedUser) => Promise<{
  state: BootstrapResponse;
  input: EstimateBootstrapInput;
  estimate: EstimatesView;
}>;

type Snapshot = {
  current: string;
  startedAt: string | null;
  weapon: string | null;
  inventory: MaterialInventory;
};

const conflict = () => new HTTPException(409, { message: "Your plans or inventory changed. Review the latest amounts and try again." });
const invalid = (message: string) => new HTTPException(422, { message });

function setStock(db: D1Database, userId: string, inventory: MaterialInventory, timestamp: string) {
  return Object.entries(inventory).map(([id, amounts]) =>
    db.prepare("UPDATE inventory SET amounts = ?, updated_at = ? WHERE user_id = ? AND material_id = ?")
      .bind(JSON.stringify(amounts), timestamp, userId, id));
}

async function undo(db: D1Database, user: AuthenticatedUser, planId: string, revision: number) {
  const row = await db.prepare("SELECT snapshot FROM material_use_undo WHERE user_id = ? AND plan_id = ? AND revision = ?")
    .bind(user.id, planId, revision).first<{ snapshot: string }>();
  if (!row) throw conflict();
  const previous = JSON.parse(row.snapshot) as Snapshot;
  const timestamp = new Date().toISOString();
  const changes = [
    ...setStock(db, user.id, previous.inventory, timestamp),
    db.prepare("UPDATE character_plans SET current = ?, started_at = ?, updated_at = ? WHERE user_id = ? AND id = ?")
      .bind(previous.current, previous.startedAt, timestamp, user.id, planId),
  ];
  if (previous.weapon) {
    changes.push(db.prepare(`UPDATE owned_weapon_instances SET current = ?1, level = json_extract(?1, '$.level'),
      ascension = json_extract(?1, '$.ascension'), updated_at = ?2 WHERE user_id = ?3
      AND id = (SELECT target_weapon_instance_id FROM character_plans WHERE user_id = ?3 AND id = ?4)`)
      .bind(previous.weapon, timestamp, user.id, planId));
  }
  changes.push(db.prepare("DELETE FROM material_use_undo WHERE user_id = ?").bind(user.id));
  await writeChanges(db, user, changes, revision);
}

export function materialUse(db: D1Database, load: Load): ApiStore["useMaterials"] {
  return async (user, planId, command) => {
    const { revision } = command;
    if (command.action === "undo") {
      await undo(db, user, planId, revision);
      return (await load(user)).state;
    }
    const { state, input, estimate } = await load(user);
    if (revision !== state.revision) throw conflict();
    const plan = state.queue.find(p => p.id === planId);
    if (!plan) throw new HTTPException(404, { message: "Active plan not found." });
    const { character, weapon } = command;
    const { current, target, weapon: owned } = plan;
    const upgradeCharacter = characterChanged(current, character);
    const weaponChanged = weapon && (!owned || weapon.level !== owned.currentLevel || weapon.ascension !== owned.currentAscension);
    if (!upgradeCharacter && !weaponChanged) throw invalid("Choose at least one upgrade.");
    if (upgradeCharacter) {
      if (!characterPlanSchema.safeParse({ current, target: character }).success ||
          !characterPlanSchema.safeParse({ current: character, target }).success ||
          !legalProgressionPoint(current.level, current.ascension) ||
          !legalProgressionPoint(character.level, character.ascension))
        throw invalid("Check your character level and ascension against the saved progress and target.");
      if (character.talents.some(n => n > talentCap(character.ascension)))
        throw invalid("Raise character ascension before upgrading these talents.");
      if (plan.source.placeholder || plan.releaseState === "archived")
        throw invalid("Character costs are not verified yet.");
    }
    if (weaponChanged) {
      if (!owned || !weaponDeltaSchema.safeParse({ ...owned, targetLevel: weapon.level, targetAscension: weapon.ascension }).success
          || weapon.level > owned.targetLevel || weapon.ascension > owned.targetAscension)
        throw invalid("Check your weapon level and ascension against the saved progress and target.");
      if ([...state.queue, ...state.inactivePlans].some(p => p.id !== planId && p.weapon?.instanceId === owned.instanceId))
        throw invalid("This weapon is shared. Choose a separate weapon before upgrading it.");
    }

    // Cost only the selected steps, even when another part of the full goal is blocked.
    const step = preparePlan(input, {
      id: plan.id, characterId: plan.characterId, priority: plan.priority, orderIndex: plan.orderIndex,
      current, target: character,
      ...(weaponChanged && owned ? { weapon: { owned: { ...owned, targetLevel: weapon.level, targetAscension: weapon.ascension } } } : {}),
    });
    if (step.blockers.length) throw invalid("Verified material costs are unavailable for this upgrade.");
    const index = estimate.queue.ids.indexOf(planId);
    if (index < 0) throw conflict();
    const preview = previewMaterialUse(input.inventory, estimate.plans.slice(0, index), step.requirements, plan.estimate.weeklyConversions);
    if (command.action === "preview") return preview;
    if (!preview.canApply) throw invalid("Not enough materials are available for this upgrade.");

    const before: MaterialInventory = {};
    const after: MaterialInventory = {};
    const deduct = (materialId: string, spend: number[]) => {
      if (!spend.some(Boolean)) return;
      const amounts = after[materialId] ?? input.inventory[materialId];
      if (!amounts || spend.some((n, i) => n > (amounts[i] ?? 0))) throw conflict();
      before[materialId] ??= amounts;
      after[materialId] = amounts.map((n, i) => n - (spend[i] ?? 0));
    };
    for (const { materialId, spend, weeklyConversions } of preview.materials) {
      deduct(materialId, spend);
      for (const { from, quantity } of weeklyConversions ?? []) deduct(from, [quantity]);
    }
    const timestamp = new Date().toISOString();
    // Snapshot the original rows before the writes. The revision trigger guards the entire batch.
    const changes = [
      db.prepare(`INSERT INTO material_use_undo (user_id, plan_id, revision, snapshot)
        SELECT p.user_id, p.id, ?, json_object('current', p.current, 'startedAt', p.started_at,
          'weapon', CASE WHEN ? THEN w.current END, 'inventory', json(?))
        FROM character_plans p LEFT JOIN owned_weapon_instances w ON w.user_id = p.user_id AND w.id = p.target_weapon_instance_id
        WHERE p.user_id = ? AND p.id = ?
        ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id, revision = excluded.revision, snapshot = excluded.snapshot`)
        .bind(revision + 1, Number(!!weaponChanged), JSON.stringify(before), user.id, planId),
      ...setStock(db, user.id, after, timestamp),
      db.prepare(`UPDATE character_plans SET current = ?, started_at = COALESCE(started_at, ?), updated_at = ?
        WHERE user_id = ? AND id = ?`).bind(JSON.stringify(character), timestamp, timestamp, user.id, planId),
    ];
    if (weaponChanged && owned) {
      changes.push(db.prepare(`UPDATE owned_weapon_instances SET current = json_set(current, '$.level', ?1, '$.ascension', ?2),
        level = ?1, ascension = ?2, updated_at = ?3 WHERE user_id = ?4 AND id = ?5`)
        .bind(weapon.level, weapon.ascension, timestamp, user.id, owned.instanceId));
    }
    await writeChanges(db, user, changes, revision);
    return (await load(user)).state;
  };
}
