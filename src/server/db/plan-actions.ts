import { HTTPException } from "hono/http-exception";
import { sameEliteDrops, validEliteDrops } from "../../domain/elite-drops";
import type { ApiQueueItem, BootstrapResponse, PlanStatus, WeeklyBoss } from "../../shared/api";
import { resinLeftToday } from "../../shared/daily-resin";
import type { DailyTask } from "../../shared/scheduler";
import { nextClaimCost, weeklyNeeds } from "../../shared/weekly";
import { characterPlanSchema, weaponDeltaSchema } from "../../shared/progression";
import type { ApiStore } from "../api/app";
import type { AuthenticatedUser } from "../auth";

type ProgressRow = Pick<ApiQueueItem, "current" | "target" | "weapon" | "completedAt"> & {
  intentTier: string;
  startedAt: string | null;
};

export function statusFor({ completedAt, startedAt, current, target, weapon, intentTier }: ProgressRow): PlanStatus {
  if (completedAt) return "done";
  const goal = target.level > 1 || target.ascension > 0 || target.talents.some((n) => n > 1)
    || (weapon && (weapon.targetLevel > 1 || weapon.targetAscension > 0));
  // Imported progress without a goal and untouched bulk additions are dormant.
  // Older edits may have retained intent_tier = 'wishlist' despite a real delta.
  const delta = current.level !== target.level || current.ascension !== target.ascension
    || current.talents.some((n, i) => n !== target.talents[i])
    || weapon?.currentLevel !== weapon?.targetLevel || weapon?.currentAscension !== weapon?.targetAscension;
  if (!goal || (intentTier === "wishlist" && !delta && !startedAt)) return "wishlist";
  return startedAt ? "in-progress" : "queued";
}

export const active = (status: PlanStatus) => status === "queued" || status === "in-progress";
const valid = (p: ApiQueueItem) => characterPlanSchema.safeParse(p).success
  && (!p.weapon || weaponDeltaSchema.safeParse(p.weapon).success);

export function readyToComplete(p: ApiQueueItem): boolean {
  return active(p.status) && valid(p) && p.estimate.expectedResin === 0 && !p.estimate.blockers.length
    && !Object.values(p.estimate.allocationMissing).some((grades) => grades.some((n) => n > 0));
}

const conflict = (message = "Your plans or inventory changed. Review the updated list and try again.") =>
  new HTTPException(409, { message });

const unplannedBossGroup = "weekly-bosses";

function claimTask(state: BootstrapResponse, boss: WeeklyBoss): DailyTask {
  const { weekly, today } = state;
  // A forecast assigns discounts in queue order. Only the order actually checked spends them.
  const resin = nextClaimCost(weekly);
  if (resin > resinLeftToday(today)) throw conflict("Not enough Resin left today for this claim.");
  const scheduled = today.tasks.find((t) => t.kind === "weeklyBoss" && t.sourceId === boss.sourceId);
  const need = weeklyNeeds(boss, state.queue).find((row) => row.missing > 0);
  const planId = scheduled?.planId ?? need?.plan.id ?? unplannedBossGroup;
  const materialId = scheduled?.materialId ?? need?.drop.materialId ?? boss.sourceId;
  return {
    id: scheduled?.id ?? JSON.stringify([planId, "weeklyBoss", materialId]), day: today.day,
    kind: "weeklyBoss", sourceId: boss.sourceId, planId, materialId, runs: 1, resin,
    ...(boss.rate && { bossLevel: boss.rate.bossLevel }),
    discounts: Number(weekly.discountsLeft > 0), checked: true,
    characterName: state.queue.find((p) => p.id === planId)?.name ?? "Weekly Bosses",
  };
}

// The task receipt stores the delta, so undo preserves stock from later edits.
// Read the saved rows even if a drop is now hidden from the inventory view.
type StockChange = { materialId: string; amounts: readonly number[]; name?: string };
async function dropChanges(db: D1Database, userId: string, drops: StockChange[], undo: boolean) {
  const rows = await db.prepare(`SELECT material_id, amounts FROM inventory WHERE user_id = ?
    AND material_id IN (SELECT value FROM json_each(?))`)
    .bind(userId, JSON.stringify(drops.map((d) => d.materialId))).all<{ material_id: string; amounts: string }>();
  const stock = new Map(rows.results.map((r) => [r.material_id, JSON.parse(r.amounts) as number[]]));
  const now = new Date().toISOString();
  return drops.map(({ materialId, amounts: delta, name }) => {
    const amounts = stock.get(materialId) ?? [];
    delta.forEach((quantity, tier) => {
      const next = (amounts[tier] ?? 0) + (undo ? -quantity : quantity);
      if (next < 0) {
        const grade = delta.length > 1 ? ` (Tier ${tier + 1})` : "";
        throw conflict(`Cannot undo this claim. Inventory needs at least ${quantity} × ${name ?? materialId}${grade}. No changes were made.`);
      }
      if (!Number.isSafeInteger(next)) throw new HTTPException(422, { message: "This amount is too large for Inventory." });
      amounts[tier] = next;
    });
    return db.prepare(`INSERT INTO inventory(user_id, material_id, amounts, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, material_id) DO UPDATE SET amounts = excluded.amounts, updated_at = excluded.updated_at`)
      .bind(userId, materialId, JSON.stringify(amounts), now);
  });
}

/** D1 batches are atomic. The revision trigger aborts the whole batch on a concurrent edit. */
export async function writeChanges(db: D1Database, user: AuthenticatedUser, changes: D1PreparedStatement[], revision?: number) {
  const guard = db.prepare("UPDATE queues SET revision = COALESCE(?, revision) + 1 WHERE user_id = ?")
    .bind(revision ?? null, user.id);
  try {
    return (await db.batch([guard, ...changes])).slice(1);
  } catch (error) {
    if (String(error).includes("STALE_PLANNER_REVISION")) throw conflict();
    throw error;
  }
}

export function planActions(db: D1Database, bootstrap: (user: AuthenticatedUser) => Promise<BootstrapResponse>): Pick<ApiStore, "planAction" | "taskCheck" | "setDailyResin"> {
  return {
    async planAction(user, { ids, action, revision }) {
      const state = await bootstrap(user);
      const all = [...state.queue, ...state.inactivePlans];
      const selected = all.filter((p) => ids.includes(p.id));
      if (selected.length !== ids.length) throw new HTTPException(404, { message: "Plan not found." });
      if (revision !== state.revision) throw conflict();
      const finishing = action === "complete" || action === "complete-ready";
      if (selected.some((p) => action === "start" ? p.status !== "queued"
        : finishing ? !active(p.status) || (action === "complete-ready" && !p.ready)
        : p.status !== "done")) throw conflict();
      if (finishing && selected.some((p) => !valid(p))) throw conflict("Check the current and target values before completing this plan.");
      if ((finishing || action === "undo") && selected.some((p) => p.weapon &&
        all.some((other) => other.id !== p.id && other.weapon?.instanceId === p.weapon?.instanceId))) {
        throw conflict("This weapon instance is shared. Choose a separate weapon before changing its progress.");
      }
      const timestamp = new Date().toISOString();
      const statements: D1PreparedStatement[] = [];
      const add = (sql: string) => statements.push(db.prepare(sql).bind(user.id, JSON.stringify(ids), timestamp));
      const plans = "user_id = ?1 AND id IN (SELECT value FROM json_each(?2))";
      const weapons = `user_id = ?1 AND id IN (SELECT target_weapon_instance_id FROM character_plans WHERE ${plans})`;
      if (action === "start") {
        add(`UPDATE character_plans SET started_at = ?3, updated_at = ?3 WHERE ${plans}`);
      } else if (finishing) {
        add(`UPDATE character_plans SET completion_snapshot = json_object(
          'current', current, 'weapon', (SELECT current FROM owned_weapon_instances WHERE id = target_weapon_instance_id AND user_id = ?1)
        ), current = target, completed_at = ?3, updated_at = ?3 WHERE ${plans}`);
        add(`UPDATE owned_weapon_instances SET current = target,
          level = json_extract(target, '$.level'), ascension = json_extract(target, '$.ascension'), updated_at = ?3 WHERE ${weapons}`);
      } else {
        if (action === "undo") {
          add(`UPDATE owned_weapon_instances SET current = (
            SELECT json_extract(completion_snapshot, '$.weapon') FROM character_plans
            WHERE ${plans} AND target_weapon_instance_id = owned_weapon_instances.id
          ), updated_at = ?3 WHERE ${weapons}`);
          add(`UPDATE owned_weapon_instances SET level = json_extract(current, '$.level'),
            ascension = json_extract(current, '$.ascension'), updated_at = ?3 WHERE ${weapons}`);
        }
        const restore = action === "undo" ? "current = json_extract(completion_snapshot, '$.current')" : "started_at = NULL, intent_tier = 'build'";
        add(`UPDATE character_plans SET ${restore}, completion_snapshot = NULL, completed_at = NULL, updated_at = ?3 WHERE ${plans}`);
      }
      await writeChanges(db, user, statements, revision);
      return bootstrap(user);
    },
    async setDailyResin(user, { day, empty, revision }) {
      const state = await bootstrap(user);
      if (day !== state.today.day) throw conflict("The game day changed. Review today's Resin.");
      if (revision !== state.revision) throw conflict();
      if (empty === state.today.resinEmpty) return state;
      const change = db.prepare(`UPDATE user_settings SET preferences =
        CASE WHEN ?1 THEN json_set(preferences, '$.emptyResinDay', ?2)
        ELSE json_remove(preferences, '$.emptyResinDay') END, updated_at = ?3 WHERE user_id = ?4`)
        .bind(Number(empty), day, new Date().toISOString(), user.id);
      await writeChanges(db, user, [change], revision);
      return bootstrap(user);
    },
    async taskCheck(user, command) {
      const { day, checked, revision, drops } = command;
      const eliteDrops = "eliteDrops" in command ? command.eliteDrops : undefined;
      const state = await bootstrap(user);
      if (day !== state.today.day) throw conflict("The game day changed. Review the new list.");
      const daily = "id" in command ? state.today.tasks.find((row) => row.id === command.id) : undefined;
      if ("id" in command && !daily) throw conflict("Today's tasks changed. Review the new list.");
      const source = "sourceId" in command ? command.sourceId : daily?.kind === "weeklyBoss" ? daily.sourceId : undefined;
      const boss = source ? state.weekly.bosses.find((row) => row.sourceId === source) : undefined;
      if (source && !boss) throw conflict("This weekly boss is no longer available.");
      if (drops && (!checked || !boss || drops.some((d) => !boss.drops.some((item) => item.materialId === d.materialId)))) {
        throw new HTTPException(422, { message: "Select only rewards from this weekly boss." });
      }
      const rewards = state.eliteMaterials ?? [];
      if (eliteDrops && (!checked || drops || !daily || !validEliteDrops(daily, eliteDrops)
        || !rewards.some(item => item.kind === "boss-drop" && item.materialId === daily.elite?.bossMaterialId)
        || eliteDrops.gems.some(gem => !rewards.some(item => item.kind === "gem" && item.materialId === gem.materialId)))) {
        throw new HTTPException(422, { message: "Check the boss rewards, World Level and number of runs." });
      }
      const receipt = boss ? boss.claim : daily?.checked ? daily : undefined;
      // A previous app version or a LINE check can have claimed without recording loot.
      const saved = boss?.claim?.drops;
      const previousElite = daily?.eliteDrops;
      const addLater = checked && receipt && ((drops && !saved) || (eliteDrops && !previousElite));
      if (Boolean(receipt) === checked && !addLater) {
        if (drops && (drops.length !== saved?.length || !drops.every((d) =>
          saved.some((row) => row.materialId === d.materialId && row.quantity === d.quantity)))) throw conflict();
        if (eliteDrops && (!previousElite || !sameEliteDrops(eliteDrops, previousElite))) throw conflict();
        return state;
      }
      if (revision !== state.revision) throw conflict();
      const delta = checked ? drops : saved;
      const changesToStock: StockChange[] = (delta ?? []).map(({ materialId, quantity }) => ({
        materialId, amounts: [quantity], name: boss?.drops.find(d => d.materialId === materialId)?.name ?? materialId,
      }));
      const eliteDelta = checked ? eliteDrops : previousElite;
      if (daily?.elite && eliteDelta) {
        const items = [{ materialId: daily.elite.bossMaterialId, amounts: [eliteDelta.boss.reduce((a, b) => a + b, 0)] },
          ...eliteDelta.gems];
        changesToStock.push(...items.map(row => ({ ...row,
          name: rewards.find(item => item.materialId === row.materialId)?.name ?? row.materialId })));
      }
      const stock = changesToStock.length ? await dropChanges(db, user.id, changesToStock, !checked) : [];
      if (receipt) {
        const edit = addLater
          ? db.prepare(`UPDATE daily_task_checks SET task = json_set(task, ?, json(?))
              WHERE user_id = ? AND game_day = ? AND task_id = ?`)
            .bind(eliteDrops ? "$.eliteDrops" : "$.drops", JSON.stringify(eliteDrops ?? drops), user.id, receipt.day, receipt.id)
          : db.prepare("DELETE FROM daily_task_checks WHERE user_id = ? AND game_day = ? AND task_id = ?")
            .bind(user.id, receipt.day, receipt.id);
        await writeChanges(db, user, [edit, ...stock], revision);
        return bootstrap(user);
      }
      const task = boss ? claimTask(state, boss) : daily;
      if (!task) throw conflict();
      const timestamp = new Date().toISOString();
      const changes = [
        db.prepare("INSERT INTO daily_task_checks (user_id, game_day, task_id, task) VALUES (?, ?, ?, ?)")
          .bind(user.id, day, task.id, JSON.stringify({ ...task, checked: true, ...(drops && { drops }), ...(eliteDrops && { eliteDrops }),
            characterName: task.characterName ?? state.queue.find((p) => p.id === task.planId)?.name })),
        ...stock,
      ];
      if (task.planId !== unplannedBossGroup) {
        changes.push(db.prepare("UPDATE character_plans SET started_at = COALESCE(started_at, ?), updated_at = ? WHERE user_id = ? AND id = ?")
          .bind(timestamp, timestamp, user.id, task.planId));
      }
      await writeChanges(db, user, changes, revision);
      return bootstrap(user);
    },
  };
}
