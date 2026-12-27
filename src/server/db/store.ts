import { rateSets } from "../../domain/rate-sets";
import { trounceLevels } from "../../domain/rates";
import { personalRateSet, recordedClaims, recordedElite, sharedEliteSamples } from "./personal-rates";
import { active, planActions, readyToComplete, statusFor, writeChanges } from "./plan-actions";
import { materialUse } from "./material-use";
import { getCharacterMaterialGuide } from "./character-material-guide";
import { discoverCharacters } from "../providers/discover-characters";
import { gameDayKey, weekKey } from "../../domain/scheduler";
import { verifyPrereleaseAggregate } from "../../domain/prerelease";
import type { DailyTask } from "../../shared/scheduler";
import type { CharacterProgress, ProgressionPoint } from "../../shared/progression";
import { characterRequirementRecordSchema, weaponRequirementRecordSchema, weeklyDomainLevelsSchema } from "../estimation/schemas";
import type { ApiStore } from "../api/app";
import type { AuthenticatedUser } from "../auth";
import { characterReleaseVersion } from "../providers/character-release-versions";
import { fetchEnkaPreview } from "../providers/enka";
import type { QueueOrder } from "../../shared/planning";
import { buildEstimatesView, type EstimateBootstrapInput, type EstimatesView } from "../estimation";
import type { ApiQueueItem, BootstrapResponse, CatalogResponse } from "../../shared/api";
import { materialLocalAssetUrl, toLocalAssetUrl } from "../../shared/assets";
import { weeklySource } from "../providers/weekly-sources";
import { weeklyOverview } from "../estimation/weekly";

const now = (): string => new Date().toISOString();
const id = (): string => crypto.randomUUID();
const json = (value: unknown): string => JSON.stringify(value);
const parse = <T>(value: string): T => JSON.parse(value) as T;
const hasQuantity = (amounts: readonly number[] | undefined) => amounts?.some(amount => amount > 0) ?? false;

type Row = Record<string, unknown>;
const all = async <T extends Row>(statement: D1PreparedStatement): Promise<T[]> => (await statement.all<T>()).results;
const one = async <T extends Row>(statement: D1PreparedStatement): Promise<T | undefined> => (await statement.first<T>()) ?? undefined;

type CatalogSourceRow = Readonly<{ sourceProvider: string | null; sourceChannel: "stable" | "prerelease" | null; version: string; sourceUrl: string; fetchedAt: string | null; etag: string | null; lastModified: string | null; verification: string | null; placeholder: number | null }>;

/** Projects normalized provenance instead of leaking persistence aliases into the API. */
export const catalogSource = (row: CatalogSourceRow) => ({
  provider: row.sourceProvider,
  channel: row.sourceChannel,
  version: row.version,
  sourceUrl: row.sourceUrl,
  fetchedAt: row.fetchedAt,
  etag: row.etag,
  lastModified: row.lastModified,
  verification: row.verification,
  placeholder: row.placeholder === null ? null : row.placeholder === 1,
});

export const isSupportedWeaponRarity = (rarity: number | null): rarity is 3 | 4 | 5 => rarity === 3 || rarity === 4 || rarity === 5;
export const enkaWeaponInstanceId = (previewId: string, characterId: string, weaponId: string): string => `enka:${previewId}:${characterId}:${weaponId}`;
export const alignRowsToOrder = <T extends { id: string }>(rows: readonly T[], orderedIds: readonly string[]): T[] => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = orderedIds.flatMap((orderedId) => { const row = byId.get(orderedId); return row === undefined ? [] : [row]; });
  const included = new Set(ordered.map((row) => row.id));
  return [...ordered, ...rows.filter((row) => !included.has(row.id))];
};

const errorResponse = (code: string, message: string, status: number): Response => Response.json({ error: { code, message } }, { status });


export function createD1Store(database: D1Database): ApiStore {
  const ensureUser = async (user: AuthenticatedUser): Promise<void> => {
    const timestamp = now();
    await database.batch([
      database.prepare("INSERT INTO users (id, account_key, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING").bind(user.id, user.id, timestamp, timestamp),
      // Preserve a legacy mid-week adjustment once, before another setting changes updated_at.
      database.prepare(`INSERT INTO user_settings (user_id, created_at, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET preferences = json_set(preferences, '$.discountSetAt', updated_at)
        WHERE remaining_discounted_claims < weekly_discounted_claims AND json_extract(preferences, '$.discountSetAt') IS NULL`)
        .bind(user.id, timestamp, timestamp),
      database.prepare("INSERT INTO queues (user_id, updated_at) VALUES (?, ?) ON CONFLICT(user_id) DO NOTHING").bind(user.id, timestamp),
    ]);
  };
  const getRevision = async (user: AuthenticatedUser) =>
    (await one<{ revision: number }>(database.prepare("SELECT revision FROM queues WHERE user_id = ?").bind(user.id)))?.revision ?? 0;
  const load = async (user: AuthenticatedUser): Promise<{ estimate: EstimatesView; state: BootstrapResponse; input: EstimateBootstrapInput }> => {
    await ensureUser(user);
    const revision = await getRevision(user);
    const [settings, plans, inventoryRows, queue, materials, providers] = await Promise.all([
      one<{ worldLevel: number; adventureRank: number; serverRegion: "America" | "Europe" | "Asia" | "TW_HK_MO"; serverTimeZone: string; displayTimeZone: string; resinPerDay: number; resinCap: number; weeklyDiscountedClaims: number; remainingDiscountedClaims: number; enkaUid: string | null; preferences: string }>(database.prepare("SELECT world_level AS worldLevel, adventure_rank AS adventureRank, server_region AS serverRegion, server_time_zone AS serverTimeZone, display_time_zone AS displayTimeZone, resin_per_day AS resinPerDay, resin_cap AS resinCap, weekly_discounted_claims AS weeklyDiscountedClaims, remaining_discounted_claims AS remainingDiscountedClaims, enka_uid AS enkaUid, preferences FROM user_settings WHERE user_id = ?").bind(user.id)),
      all<{ id: string; characterId: string; source: string; priority: "Must" | "Next" | "Later"; roleLabel: string | null; intentTier: string; startedAt: string | null; completedAt: string | null; targetWeaponInstanceId: string | null; orderIndex: number; current: string; target: string; name: string; imageUrl: string | null; releaseState: string; firstLiveVersion: string | null; version: string; sourceUrl: string; sourceProvider: string | null; sourceChannel: "stable" | "prerelease" | null; fetchedAt: string | null; etag: string | null; lastModified: string | null; verification: string | null; placeholder: number | null; changeMarker: string | null; weaponId: string | null; weaponName: string | null; weaponImageUrl: string | null; weaponRarity: 3 | 4 | 5 | null; weaponCurrent: string | null; weaponTarget: string | null; weaponRefinement: number | null }>(database.prepare("SELECT plans.id, plans.character_id AS characterId, plans.source, plans.priority, plans.role_label AS roleLabel, plans.intent_tier AS intentTier, plans.started_at AS startedAt, plans.completed_at AS completedAt, plans.target_weapon_instance_id AS targetWeaponInstanceId, plans.order_index AS orderIndex, plans.current, plans.target, characters.name, characters.asset_url AS imageUrl, characters.release_state AS releaseState, json_extract(characters.metadata, '$.firstLiveVersion') AS firstLiveVersion, characters.version, characters.source_url AS sourceUrl, snapshots.provider AS sourceProvider, snapshots.channel AS sourceChannel, snapshots.fetched_at AS fetchedAt, snapshots.etag, snapshots.last_modified AS lastModified, snapshots.verification, COALESCE(json_extract(characters.metadata, '$.placeholder'), snapshots.placeholder) AS placeholder, requirements.change_marker AS changeMarker, owned.weapon_id AS weaponId, weapons.name AS weaponName, weapons.asset_url AS weaponImageUrl, weapons.rarity AS weaponRarity, owned.current AS weaponCurrent, owned.target AS weaponTarget, owned.refinement AS weaponRefinement FROM character_plans AS plans JOIN characters ON characters.id = plans.character_id LEFT JOIN provider_snapshots AS snapshots ON snapshots.id = characters.source_snapshot_id LEFT JOIN requirement_sets AS requirements ON requirements.entity_kind = 'character' AND requirements.entity_id = characters.id AND requirements.active = 1 LEFT JOIN owned_weapon_instances AS owned ON owned.id = plans.target_weapon_instance_id AND owned.user_id = plans.user_id LEFT JOIN weapons ON weapons.id = owned.weapon_id WHERE plans.user_id = ? ORDER BY plans.order_index").bind(user.id)),
      all<{ materialId: string; amounts: string }>(database.prepare("SELECT material_id AS materialId, amounts FROM inventory WHERE user_id = ?").bind(user.id)),
      one<{ mode: "manual" | "automatic"; itemIds: string; undoMaterialPlanId: string | null }>(database.prepare(`
        SELECT q.mode, q.item_ids AS itemIds, u.plan_id AS undoMaterialPlanId FROM queues q
        LEFT JOIN material_use_undo u ON u.user_id = q.user_id AND u.revision = q.revision WHERE q.user_id = ?`).bind(user.id)),
      all<{ materialId: string; name: string; kind: string; imageUrl: string | null; sourceUrl: string; sourceStamp: string }>(database.prepare("SELECT id AS materialId, name, kind, json_extract(metadata, '$.imageUrl') AS imageUrl, source_url AS sourceUrl, source_stamp AS sourceStamp FROM materials WHERE active = 1 ORDER BY name")),
      all<{ provider: string; activeSnapshotId: string | null; lastSuccessAt: string | null; lastError: string | null }>(database.prepare("SELECT provider, active_snapshot_id AS activeSnapshotId, last_success_at AS lastSuccessAt, last_error AS lastError FROM provider_sync_states")),
    ]);
    const order: QueueOrder = queue?.mode === "manual" ? { mode: "manual", ids: parse<string[]>(queue.itemIds) } : { mode: "automatic" };
    const inventoryByMaterial = new Map(inventoryRows.map((row) => [row.materialId, parse<number[]>(row.amounts)]));
    const [rows, weaponRows] = await Promise.all([
      all<{ entityId: string; requirements: string; releaseState: "released" | "prerelease"; metadata: string }>(database.prepare("SELECT requirements.entity_id AS entityId, requirements.requirements, characters.release_state AS releaseState, characters.metadata FROM requirement_sets AS requirements JOIN characters ON characters.id = requirements.entity_id WHERE requirements.entity_kind = 'character' AND requirements.active = 1")),
      all<{ entityId: string; requirements: string }>(database.prepare("SELECT entity_id AS entityId, requirements FROM requirement_sets WHERE entity_kind = 'weapon' AND active = 1")),
    ]);
    const sourceRows = await all<{ id: string; metadata: string }>(database.prepare("SELECT id, metadata FROM materials WHERE active = 1"));
    const characterRequirements = rows.flatMap((row) => {
      try { const value = parse<{ mappings: EstimateBootstrapInput["characterRequirements"][number]["mappings"]; prerelease?: EstimateBootstrapInput["characterRequirements"][number]["prerelease"] }>(row.requirements); return [{ characterId: row.entityId, releaseState: row.releaseState, mappings: value.mappings, ...(value.prerelease === undefined ? {} : { prerelease: value.prerelease }) }]; } catch { return []; }
    });
    const bossByDrop = new Map<string, string>();
    const sources = sourceRows.flatMap((row) => {
      try {
        const { source } = parse<{ source?: EstimateBootstrapInput["sources"][number] | null }>(row.metadata);
        if (!source) return [];
        if (source.kind === "weeklyBoss") {
          const boss = weeklySource(source.sourceId, source.weeklyMaterialId);
          // Old snapshots used the drop ID as a source. Unresolved drops cannot each get a claim.
          if (boss === source.weeklyMaterialId && /^\d+$/.test(boss)) return [];
          bossByDrop.set(source.weeklyMaterialId, boss);
        }
        return [source];
      } catch { return []; }
    });
    const weaponRequirements = weaponRows.flatMap((row) => { try { return [{ weaponId: row.entityId, mappings: parse<{ mappings: EstimateBootstrapInput["weaponRequirements"][number]["mappings"] }>(row.requirements).mappings }]; } catch { return []; } });
    const asOf = now();
    const day = gameDayKey(new Date(asOf), settings?.serverTimeZone ?? "Asia/Bangkok", 4);
    const week = weekKey(day, 1);
    const [checks, claims, eliteClaims] = await Promise.all([
      all<{ task: string }>(database.prepare("SELECT task FROM daily_task_checks WHERE user_id = ? AND game_day BETWEEN ? AND ? ORDER BY game_day, task_id").bind(user.id, week, day)),
      recordedClaims(database, user.id, day),
      recordedElite(database, user.id, day),
    ]);
    const weekChecks = checks.map((row) => {
      const task = parse<DailyTask>(row.task);
      return task.kind === "weeklyBoss"
        ? { ...task, sourceId: bossByDrop.get(task.materialId) ?? weeklySource(task.sourceId, task.materialId) }
        : task;
    });
    const preferences = parse<{ emptyResinDay?: string; discountSetAt?: string; weeklyDomainLevels?: unknown }>(settings?.preferences ?? "{}");
    const weeklyDomainLevels = weeklyDomainLevelsSchema.safeParse(preferences.weeklyDomainLevels).data ?? {};
    const limit = settings?.weeklyDiscountedClaims ?? 3;
    const adjusted = new Date(preferences.discountSetAt ?? "");
    const adjustedThisWeek = settings && Number.isFinite(adjusted.getTime())
      && weekKey(gameDayKey(adjusted, settings.serverTimeZone, 4), 1) === week;
    const startingDiscounts = adjustedThisWeek ? Math.min(limit, settings.remainingDiscountedClaims) : limit;
    const resolvedPlans = plans.map((plan) => {
      let weapon: ApiQueueItem["weapon"] = null;
      if (plan.targetWeaponInstanceId && plan.weaponId && plan.weaponName && isSupportedWeaponRarity(plan.weaponRarity)
        && plan.weaponCurrent && plan.weaponTarget) {
        const current = parse<ProgressionPoint>(plan.weaponCurrent);
        const target = parse<ProgressionPoint>(plan.weaponTarget);
        weapon = {
          instanceId: plan.targetWeaponInstanceId, weaponId: plan.weaponId, name: plan.weaponName,
          imageUrl: toLocalAssetUrl(plan.weaponImageUrl), rarity: plan.weaponRarity, refinement: plan.weaponRefinement ?? 1,
          currentLevel: current.level, currentAscension: current.ascension, targetLevel: target.level, targetAscension: target.ascension,
        };
      }
      const resolved = { ...plan, weapon, current: parse<CharacterProgress>(plan.current), target: parse<CharacterProgress>(plan.target) };
      return { ...resolved, status: statusFor(resolved) };
    });
    const input: EstimateBootstrapInput = {
      checks: weekChecks,
      resinEmptyToday: preferences.emptyResinDay === day,
      asOf, settings: { weeklyDomainLevels, worldLevel: settings?.worldLevel ?? 8, adventureRank: settings?.adventureRank ?? 60, serverRegion: settings?.serverRegion ?? "Asia", serverTimeZone: settings?.serverTimeZone ?? "Asia/Bangkok", resinPerDay: settings?.resinPerDay ?? 180, resinCap: settings?.resinCap ?? 200, weeklyDiscountedClaims: limit, remainingDiscountedClaims: startingDiscounts, resetHour: 4 },
      queue: order, inventory: Object.fromEntries(inventoryByMaterial),
      plans: resolvedPlans.filter((p) => active(p.status)).map((p) => ({
        id: p.id, characterId: p.characterId, priority: p.priority, orderIndex: p.orderIndex,
        current: p.current, target: p.target, ...(p.weapon ? { weapon: { owned: p.weapon } } : {}),
      })),
      characterRequirements: characterRequirements.filter((row) => characterRequirementRecordSchema.safeParse(row).success),
      weaponRequirements: weaponRequirements.filter((row) => weaponRequirementRecordSchema.safeParse(row).success),
      sources,
    };
    const estimate = buildEstimatesView(input);
    const estimateById = new Map(estimate.plans.map((plan) => [plan.id, plan]));
    const enrichedPlans = alignRowsToOrder(resolvedPlans, estimate.queue.ids)
      .map((plan) => ({ ...plan, estimate: estimateById.get(plan.id) }));
    const normalizedSettings = settings === undefined ? { worldLevel: 8, adventureRank: 60, serverRegion: "Asia", serverTimeZone: "Asia/Bangkok", displayTimeZone: "Asia/Bangkok", resinPerDay: 180, resinCap: 200, weeklyDiscountedClaims: 3, remainingDiscountedClaims: 3, enkaUid: null } : { worldLevel: settings.worldLevel, adventureRank: settings.adventureRank, serverRegion: settings.serverRegion, serverTimeZone: settings.serverTimeZone, displayTimeZone: settings.displayTimeZone, resinPerDay: settings.resinPerDay, resinCap: settings.resinCap, weeklyDiscountedClaims: settings.weeklyDiscountedClaims, remainingDiscountedClaims: startingDiscounts, enkaUid: settings.enkaUid };
    const totalNeeded = estimate.plans.reduce<Record<string, number[]>>((result, plan) => { for (const [materialId, amounts] of Object.entries(plan.allocation.missing)) { const current = result[materialId] ?? []; result[materialId] = Array.from({ length: Math.max(current.length, amounts.length) }, (_, index) => (current[index] ?? 0) + (amounts[index] ?? 0)); } return result; }, {});
    const totalCrafted = estimate.plans.reduce<Record<string, number[]>>((result, plan) => { for (const [materialId, amounts] of Object.entries(plan.allocation.crafted ?? {})) { if (!amounts.some((amount) => amount > 0)) continue; const current = result[materialId] ?? []; result[materialId] = Array.from({ length: Math.max(current.length, amounts.length) }, (_, index) => (current[index] ?? 0) + (amounts[index] ?? 0)); } return result; }, {});
    const totalRequired = estimate.plans.reduce<Record<string, number[]>>((result, plan) => { for (const [materialId, amounts] of Object.entries(plan.requirements)) { const current = result[materialId] ?? []; result[materialId] = Array.from({ length: Math.max(current.length, amounts.length) }, (_, index) => (current[index] ?? 0) + (amounts[index] ?? 0)); } return result; }, {});
    const inventoryItems = materials.filter(({ materialId }) =>
      hasQuantity(inventoryByMaterial.get(materialId)) || hasQuantity(totalNeeded[materialId]) || hasQuantity(totalRequired[materialId])
    ).map((material) => {
      const crafted = totalCrafted[material.materialId];
      return { materialId: material.materialId, name: material.name, kind: material.kind, imageUrl: materialLocalAssetUrl(material.imageUrl, material.materialId), owned: inventoryByMaterial.get(material.materialId) ?? [], needed: totalNeeded[material.materialId] ?? [], ...(crafted ? { crafted } : {}), source: { provider: null, channel: null, version: material.sourceStamp, sourceUrl: material.sourceUrl, fetchedAt: null, etag: null, lastModified: null, verification: null, placeholder: null } };
    });
    const items: ApiQueueItem[] = enrichedPlans.map((plan) => {
      const { weapon } = plan;
      const blockers = [...(plan.estimate?.blockers ?? [])];
      if (active(plan.status)) {
        const preview = input.characterRequirements.find((r) => r.characterId === plan.characterId)?.prerelease;
        if (!blockers.length && (plan.placeholder || plan.releaseState === "archived" ||
          (plan.releaseState === "prerelease" && (!preview || verifyPrereleaseAggregate(preview).status !== "verified")))) {
          blockers.push("Progression data is unverified. Review this plan individually.");
        }
        if (plan.targetWeaponInstanceId && !weapon) blockers.push("Selected weapon progress is unavailable.");
      }
      const incompleteCosts = blockers.some((blocker) => /^(missing-canonical-requirements|prerelease-unverified|invalid-progression|Progression data is unverified|Selected weapon progress is unavailable)/.test(blocker));
      const moraRequired = incompleteCosts ? undefined : plan.estimate?.requirements.mora?.[0];
      const allocationRequired = incompleteCosts ? undefined : plan.estimate?.requirements;
      const craftedEntries = incompleteCosts ? [] : Object.entries(plan.estimate?.allocation.crafted ?? {}).filter(([, amounts]) => amounts.some((amount) => amount > 0));
      const allocationCrafted = craftedEntries.length > 0 ? Object.fromEntries(craftedEntries) : undefined;
      const item: ApiQueueItem = {
        id: plan.id, characterId: plan.characterId, name: plan.name, imageUrl: toLocalAssetUrl(plan.imageUrl),
        releaseState: plan.releaseState as ApiQueueItem["releaseState"], version: plan.version,
        releaseVersion: characterReleaseVersion(plan.characterId, plan.releaseState, plan.firstLiveVersion), source: catalogSource(plan),
        // Older snapshots stored verification or first capture in the change field.
        changeMarker: plan.changeMarker === "verified-provider-match" || plan.changeMarker === "initial-capture"
          ? null : plan.changeMarker,
        priority: plan.priority, orderIndex: plan.orderIndex, roleLabel: plan.roleLabel,
        current: plan.current, target: plan.target, weapon, status: plan.status, completedAt: plan.completedAt, ready: false,
        estimate: {
          expectedResin: plan.estimate?.resin.expected ?? 0, bestResin: plan.estimate?.resin.best ?? 0,
          conservativeResin: plan.estimate?.resin.conservative ?? 0, blockers,
          canStartDate: plan.estimate?.canStartDate ?? "", completionDate: plan.estimate?.completionDate ?? "",
          allocationMissing: plan.estimate?.allocation.missing ?? {},
          ...(allocationRequired === undefined ? {} : { allocationRequired }),
          ...(allocationCrafted === undefined ? {} : { allocationCrafted }),
          ...(plan.estimate?.weeklyConversions && { weeklyConversions: plan.estimate.weeklyConversions }),
          ...(moraRequired === undefined ? {} : { moraRequired }),
        },
      };
      if (active(item.status) && item.weapon && plans.some((p) =>
        p.id !== item.id && p.targetWeaponInstanceId === item.weapon?.instanceId)) {
        blockers.push("This weapon instance is shared. Choose a separate weapon to close this plan.");
      }
      return { ...item, ready: readyToComplete(item) };
    });
    const weekly = weeklyOverview(day, { ...normalizedSettings, weeklyDomainLevels }, weekChecks, sources, materials);
    const eliteSources = sources.filter(source => source.kind === "eliteBoss");
    const today = { ...estimate.today, tasks: estimate.today.tasks.map((task) => {
      const material = materials.find((row) => row.materialId === task.materialId);
      const boss = task.kind === "weeklyBoss" && weekly.bosses.find((row) => row.sourceId === task.sourceId);
      if (boss && !material && task.sourceId === task.materialId) {
        return { ...task, sourceName: boss.name, materialName: boss.name, imageUrl: boss.drops[0]?.imageUrl ?? null };
      }
      // A gem-only deficit can schedule a boss whose material isn't in Inventory.
      // Snapshot the source and WL at check time, including checks made in LINE.
      // Never relabel historical checks with today's world level.
      const source = task.kind === "eliteBoss" && !task.checked
        ? eliteSources.find(s => s.sourceId === task.sourceId &&
          (s.bossMaterialId === task.materialId || s.gemMaterialId === task.materialId)) : undefined;
      return { ...task, ...(boss && { sourceName: boss.name }),
        ...(source && { elite: { worldLevel: normalizedSettings.worldLevel,
          bossMaterialId: source.bossMaterialId, gemMaterialId: source.gemMaterialId } }),
        materialName: material?.name ?? task.materialId, imageUrl: materialLocalAssetUrl(material?.imageUrl, task.materialId) };
    }) };
    const eliteIds = new Set(today.tasks.flatMap(task => task.elite ? [task.elite.bossMaterialId] : []));
    // The progression mapping contains a preferred gem, not a full loot table.
    // Multi-element bosses can drop other gems. Brilliant Diamond is Traveler-only.
    const eliteMaterials = eliteIds.size ? materials.filter(item =>
      (item.kind === "boss-drop" && eliteIds.has(item.materialId)) ||
      (item.kind === "gem" && item.materialId !== "104101")
    ).map(({ materialId, kind, name, imageUrl }) => ({
      materialId, kind, name, imageUrl: materialLocalAssetUrl(imageUrl, materialId),
    })) : [];
    const state: BootstrapResponse = {
      revision, today, weekly, user, settings: normalizedSettings, eliteMaterials,
      ...(queue?.undoMaterialPlanId ? { undoMaterialPlanId: queue.undoMaterialPlanId } : {}),
      queueMode: queue?.mode ?? "automatic", queue: items.filter((p) => active(p.status)), inactivePlans: items.filter((p) => !active(p.status)),
      inventory: Object.fromEntries(inventoryItems.map((item) => [item.materialId, item.owned])), inventoryItems, estimates: { expectedResin: estimate.totals.resin.expected, blockers: items.flatMap((p) => p.estimate.blockers.map((b) => `${p.id}: ${b}`)), schedule: estimate.plans.map((plan) => ({ id: plan.id, completionDate: plan.completionDate, resin: plan.resin.expected })) }, dataStatus: { providers },
      capturedRates: [...rateSets, personalRateSet(claims, bossByDrop, weekly, eliteClaims,
        new Map(materials.map(item => [item.materialId, item.name])))] };
    return { state, estimate, input };
  };
  const bootstrap = async (user: AuthenticatedUser) => (await load(user)).state;
  const estimates = async (user: AuthenticatedUser) => (await load(user)).estimate;
  const withBootstrap = async (user: AuthenticatedUser): Promise<unknown> => bootstrap(user);
  const setInventory = (userId: string, materialId: string, amounts: number[], timestamp: string) =>
    database.prepare(`INSERT INTO inventory (user_id, material_id, amounts, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, material_id) DO UPDATE SET amounts = excluded.amounts, updated_at = excluded.updated_at`)
      .bind(userId, materialId, json(amounts), timestamp);
  const requireOwnedWeaponInstance = async (user: AuthenticatedUser, instanceId: string): Promise<void> => {
    const owned = await one<{ id: string }>(database.prepare("SELECT id FROM owned_weapon_instances WHERE id = ? AND user_id = ?").bind(instanceId, user.id));
    if (await one(database.prepare("SELECT id FROM character_plans WHERE target_weapon_instance_id = ? AND user_id = ? AND completed_at IS NOT NULL").bind(instanceId, user.id))) {
      throw errorResponse("PLAN_DONE", "Reopen the completed plan before editing its weapon.", 409);
    }
    if (owned === undefined) throw errorResponse("OWNED_WEAPON_NOT_FOUND", "Owned weapon instance was not found for this user", 404);
  };
  const requireEquipableWeapon = async (weaponId: string): Promise<void> => {
    const weapon = await one<{ rarity: number }>(database.prepare("SELECT rarity FROM weapons WHERE id = ?").bind(weaponId));
    if (weapon === undefined || !isSupportedWeaponRarity(weapon.rarity)) throw errorResponse("WEAPON_NOT_EQUIPPABLE", "Weapon catalog data is missing a supported rarity", 422);
  };
  const validatePlanWeapon = async (user: AuthenticatedUser, plan: { weapon?: { instanceId?: string | undefined; weaponId: string } | undefined; targetWeaponInstanceId?: string | null | undefined }, fallbackId: string | null): Promise<void> => {
    if (plan.weapon !== undefined) {
      await requireEquipableWeapon(plan.weapon.weaponId);
      if (plan.weapon.instanceId !== undefined) await requireOwnedWeaponInstance(user, plan.weapon.instanceId);
      return;
    }
    const selected = plan.targetWeaponInstanceId ?? fallbackId;
    if (selected !== null) await requireOwnedWeaponInstance(user, selected);
  };
  return {
    bootstrap,
    sharedEliteSamples: () => sharedEliteSamples(database),
    useMaterials: materialUse(database, load),
    ...planActions(database, bootstrap),
    materialGuide: (id) => getCharacterMaterialGuide(database,id),
    discoverCharacters: () => discoverCharacters(database),
    catalogs: async () => {
      const [characters, weapons] = await Promise.all([
        all<Omit<CatalogResponse["characters"][number], "source" | "releaseVersion"> & CatalogSourceRow & { firstLiveVersion: string | null }>(database.prepare(`
          SELECT characters.id, characters.name, characters.release_state AS releaseState, json_extract(characters.metadata, '$.firstLiveVersion') AS firstLiveVersion, characters.version,
            characters.asset_url AS assetUrl, json_extract(characters.material_guide, '$.artUrl') AS artUrl,
            json_extract(characters.material_guide, '$.element') AS element, characters.source_url AS sourceUrl,
            snapshots.provider AS sourceProvider, snapshots.channel AS sourceChannel, snapshots.fetched_at AS fetchedAt,
            snapshots.etag, snapshots.last_modified AS lastModified, snapshots.verification,
            COALESCE(json_extract(characters.metadata, '$.placeholder'), snapshots.placeholder) AS placeholder
          FROM characters LEFT JOIN provider_snapshots AS snapshots ON snapshots.id = characters.source_snapshot_id
          WHERE characters.release_state != 'archived' ORDER BY characters.name`)),
        all<{ id: string; name: string; rarity: number; weaponType: string; assetUrl: string | null; sourceVersion: string } & Omit<CatalogSourceRow, "version">>(database.prepare("SELECT weapons.id, weapons.name, weapons.rarity, weapons.weapon_type AS weaponType, weapons.asset_url AS assetUrl, COALESCE(snapshots.version, weapons.source_stamp) AS sourceVersion, weapons.source_url AS sourceUrl, snapshots.provider AS sourceProvider, snapshots.channel AS sourceChannel, snapshots.fetched_at AS fetchedAt, snapshots.etag, snapshots.last_modified AS lastModified, snapshots.verification, COALESCE(json_extract(weapons.metadata, '$.placeholder'), snapshots.placeholder) AS placeholder FROM weapons LEFT JOIN provider_snapshots AS snapshots ON snapshots.id = weapons.source_snapshot_id WHERE COALESCE(weapons.metadata->>'channel','') != 'archived' ORDER BY weapons.name")),
      ]);
      return {
        characters: characters.map(({ id, name, releaseState, firstLiveVersion, version, assetUrl, artUrl, element, ...source }) => ({
          id, name, releaseState, version, releaseVersion: characterReleaseVersion(id, releaseState, firstLiveVersion),
          assetUrl: toLocalAssetUrl(assetUrl), artUrl: toLocalAssetUrl(artUrl), element: element ?? null,
          source: catalogSource({ ...source, version }),
        })),
        weapons: weapons.map(({ id, name, rarity, weaponType, assetUrl, sourceVersion, ...source }) => ({ id, name, rarity, weaponType, assetUrl: toLocalAssetUrl(assetUrl), source: catalogSource({ ...source, version: sourceVersion }) })),
      };
    },
    createPlan: async (user, plan) => {
      await ensureUser(user);
      const revision = await getRevision(user);
      if (await one(database.prepare("SELECT id FROM character_plans WHERE user_id = ? AND character_id = ?").bind(user.id, plan.characterId))) {
        throw errorResponse("EXISTING_PLAN", "This character already has a plan. Check Wishlist and Done.", 409);
      }
      const planId = id(); const timestamp = now();
      const weaponInstanceId = plan.weapon?.instanceId ?? (plan.weapon === undefined ? plan.targetWeaponInstanceId ?? null : id());
      await validatePlanWeapon(user, plan, null);
      const statements: D1PreparedStatement[] = [];
      if (plan.weapon !== undefined && weaponInstanceId !== null) statements.push(database.prepare("INSERT INTO owned_weapon_instances (id,user_id,weapon_id,current,target,level,ascension,refinement,equipped_character_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET weapon_id=excluded.weapon_id,current=excluded.current,target=excluded.target,level=excluded.level,ascension=excluded.ascension,refinement=excluded.refinement,equipped_character_id=excluded.equipped_character_id,updated_at=excluded.updated_at WHERE owned_weapon_instances.user_id=excluded.user_id").bind(weaponInstanceId, user.id, plan.weapon.weaponId, json({ level: plan.weapon.currentLevel, ascension: plan.weapon.currentAscension }), json({ level: plan.weapon.targetLevel, ascension: plan.weapon.targetAscension }), plan.weapon.currentLevel, plan.weapon.currentAscension, plan.weapon.refinement, plan.characterId, timestamp, timestamp));
      statements.push(database.prepare("INSERT INTO character_plans (id, user_id, character_id, source, priority, role_label, intent_tier, target_weapon_instance_id, order_index, current, target, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(planId, user.id, plan.characterId, plan.source, plan.priority, plan.roleLabel ?? null, plan.intentTier, weaponInstanceId, plan.orderIndex, json(plan.current), json(plan.target), timestamp, timestamp));
      await writeChanges(database, user, statements, revision);
      return { planId, state: await withBootstrap(user) };
    },
    updatePlan: async (user, planId, plan) => {
      const revision = await getRevision(user);
      const existing = await one<{ id: string; completed_at: string | null; current: string; target: string; source: "manual" | "enka"; priority: "Must" | "Next" | "Later"; order_index: number; character_id: string; role_label: string | null; intent_tier: "build" | "farm" | "wishlist"; target_weapon_instance_id: string | null }>(database.prepare("SELECT id, completed_at, current, target, source, priority, order_index, character_id, role_label, intent_tier, target_weapon_instance_id FROM character_plans WHERE id = ? AND user_id = ?").bind(planId, user.id));
      if (existing === undefined) return null;
      if (existing.completed_at) throw errorResponse("PLAN_DONE", "Reopen this plan before editing it.", 409);
      const timestamp = now();
      const weaponInstanceId = plan.weapon?.instanceId ?? (plan.weapon === undefined ? (plan.targetWeaponInstanceId === undefined ? existing.target_weapon_instance_id : plan.targetWeaponInstanceId) : id());
      await validatePlanWeapon(user, plan, existing.target_weapon_instance_id);
      const statements: D1PreparedStatement[] = [];
      if (plan.weapon !== undefined && weaponInstanceId !== null) statements.push(database.prepare("INSERT INTO owned_weapon_instances (id,user_id,weapon_id,current,target,level,ascension,refinement,equipped_character_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET weapon_id=excluded.weapon_id,current=excluded.current,target=excluded.target,level=excluded.level,ascension=excluded.ascension,refinement=excluded.refinement,equipped_character_id=excluded.equipped_character_id,updated_at=excluded.updated_at WHERE owned_weapon_instances.user_id=excluded.user_id").bind(weaponInstanceId, user.id, plan.weapon.weaponId, json({ level: plan.weapon.currentLevel, ascension: plan.weapon.currentAscension }), json({ level: plan.weapon.targetLevel, ascension: plan.weapon.targetAscension }), plan.weapon.currentLevel, plan.weapon.currentAscension, plan.weapon.refinement, plan.characterId ?? existing.character_id, timestamp, timestamp));
      if (plan.weapon === undefined && plan.characterId !== undefined && plan.characterId !== existing.character_id && weaponInstanceId !== null) statements.push(database.prepare("UPDATE owned_weapon_instances SET equipped_character_id = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(plan.characterId, timestamp, weaponInstanceId, user.id));
      statements.push(database.prepare("UPDATE character_plans SET character_id = ?, source = ?, priority = ?, role_label = ?, intent_tier = ?, target_weapon_instance_id = ?, order_index = ?, current = ?, target = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(plan.characterId ?? existing.character_id, plan.source ?? existing.source, plan.priority ?? existing.priority, plan.roleLabel ?? (existing.role_label === "Wishlist" && (plan.target || plan.weapon) ? null : existing.role_label), plan.intentTier ?? ((plan.target || plan.weapon) && existing.intent_tier === "wishlist" ? "build" : existing.intent_tier), weaponInstanceId, plan.orderIndex ?? existing.order_index, json(plan.current ?? parse(existing.current)), json(plan.target ?? parse(existing.target)), timestamp, planId, user.id));
      await writeChanges(database, user, statements, revision);
      return { planId, state: await withBootstrap(user) };
    },
    deletePlan: async (user, planId) => {
      const [result] = await writeChanges(database, user, [database.prepare("DELETE FROM character_plans WHERE id = ? AND user_id = ? AND completed_at IS NULL").bind(planId, user.id)]);
      return result!.meta.changes > 0 ? { planId, state: await withBootstrap(user) } : null;
    },
    putInventory: async (user, materialId, amounts) => {
      await ensureUser(user);
      await writeChanges(database, user, [setInventory(user.id, materialId, amounts, now())]);
      return withBootstrap(user);
    },
    putWeeklyInventory: async (user, { revision, sourceId, items }) => {
      const state = await bootstrap(user);
      if (state.revision !== revision) throw errorResponse("PLANNER_CONFLICT", "Inventory changed. Reopen to review the latest amounts.", 409);
      const boss = state.weekly.bosses.find(row => row.sourceId === sourceId);
      if (!boss || items.some(item => !boss.drops.some(drop => drop.materialId === item.materialId))) {
        throw errorResponse("INVALID_WEEKLY_DROP", "Choose talent drops from this weekly boss.", 422);
      }
      const timestamp = now();
      const changes = items.filter(({ materialId, quantity }) => (state.inventory[materialId]?.[0] ?? 0) !== quantity)
        .map(({ materialId, quantity }) => setInventory(user.id, materialId, [quantity], timestamp));
      if (!changes.length) return state;
      await writeChanges(database, user, changes, revision);
      return withBootstrap(user);
    },
    putQueue: async (user, queue) => {
      await ensureUser(user);
      const revision = await getRevision(user);
      const ids = queue.mode === "manual" ? queue.ids : [];
      const valid = await one<{count: number}>(database.prepare(
        "SELECT count(*) AS count FROM character_plans WHERE user_id=? AND id IN (SELECT value FROM json_each(?))"
      ).bind(user.id, json(ids)));
      if (valid?.count !== ids.length) throw errorResponse("INVALID_QUEUE", "Review your active queue and try again.", 422);
      await writeChanges(database, user, [database.prepare(
        "UPDATE queues SET mode=?, item_ids=?, updated_at=? WHERE user_id=?"
      ).bind(queue.mode, json(ids), now(), user.id)], revision);
      return withBootstrap(user);
    },
    resetQueue: async (user) => { await ensureUser(user); await database.prepare("UPDATE queues SET revision = revision + 1, mode = 'automatic', item_ids = '[]', updated_at = ? WHERE user_id = ?").bind(now(), user.id).run(); return withBootstrap(user); },
    saveEnkaPreview: async (user, preview) => {
      await ensureUser(user);
      const mappings = await all<{ id: string; metadata: string }>(database.prepare("SELECT id, metadata FROM characters")).then((rows) => new Map(rows.flatMap((row) => {
        try { const mapping = parse<{ enkaTalentOrder?: readonly string[]; enkaTalentBonusSkillIds?: readonly string[] }>(row.metadata); return mapping.enkaTalentOrder?.length === 3 ? [[row.id, mapping]] : []; } catch { return []; }
      })));
      const fetched = await fetchEnkaPreview(fetch, "https://enka.network", preview.uid, (avatarId, skills, bonuses) => {
        const mapping = mappings.get(String(avatarId));
        if (mapping?.enkaTalentOrder === undefined) return null;
        const values = mapping.enkaTalentOrder.map((skillId) => Math.max(1, (skills[skillId] ?? 1) - ((mapping.enkaTalentBonusSkillIds ?? []).includes(skillId) ? (bonuses[skillId] ?? 0) : 0)));
        return [values[0]!, values[1]!, values[2]!];
      });
      const previewId = id();
      await writeChanges(database, user, [database.prepare("INSERT INTO enka_previews (id, user_id, uid, payload, ttl_seconds, fetched_at) VALUES (?, ?, ?, ?, ?, ?)").bind(previewId, user.id, preview.uid, json(fetched), fetched.ttlSeconds, fetched.fetchedAt)]);
      const existing = await all<{ id: string; characterId: string; name: string }>(database.prepare("SELECT plans.id, plans.character_id AS characterId, characters.name FROM character_plans AS plans JOIN characters ON characters.id = plans.character_id WHERE plans.user_id = ?").bind(user.id));
      const plansByCharacter = new Map(existing.map((plan) => [plan.characterId, plan]));
      return { previewId, ttlSeconds: fetched.ttlSeconds, showcaseOpen: fetched.showcaseOpen, characters: fetched.preview.characters.map((character) => ({ ...character, ...(plansByCharacter.get(character.characterId) === undefined ? {} : { planId: plansByCharacter.get(character.characterId)!.id, name: plansByCharacter.get(character.characterId)!.name }) })), weapons: fetched.weapons, reviewBlockedCharacterIds: fetched.reviewBlockedCharacterIds };
    },
    applyEnkaPreview: async (user, input) => {
      await ensureUser(user);
      const revision = await getRevision(user);
      if (input.previewId.startsWith("archive:")) throw errorResponse("ARCHIVED_IMPORT", "Request a fresh Enka preview.", 409);
      const stored = await one<{ payload: string; appliedAt: string | null }>(database.prepare("SELECT payload, applied_at AS appliedAt FROM enka_previews WHERE id = ? AND user_id = ?").bind(input.previewId, user.id));
      if (stored === undefined) throw new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "Enka preview was not found for this user" } }), { status: 404, headers: { "content-type": "application/json" } });
      if (stored.appliedAt !== null) throw errorResponse("ENKA_PREVIEW_ALREADY_APPLIED", "This Enka preview has already been applied", 409);
      const imported = parse<{ preview: { characters: { characterId: string; level: number; ascension: number; talents: readonly [number, number, number] }[] }; weapons: { itemId: string; equippedCharacterId: string; level: number; ascension: number; refinement: number }[]; reviewBlockedCharacterIds?: string[] }>(stored.payload);
      const preview = imported.preview;
      const plans = await all<{ id: string; characterId: string; source: "manual" | "enka"; priority: string; target: string; current: string; completed_at: string | null }>(database.prepare("SELECT id, character_id AS characterId, source, priority, target, current, completed_at FROM character_plans WHERE user_id = ?").bind(user.id));
      const selected = new Set(input.selectedPlanIds);
      const selectedCharacters = new Set(input.selectedCharacterIds);
      for (const plan of plans) if (selected.has(plan.id)) selectedCharacters.add(plan.characterId);
      const timestamp = now();
      if (plans.some((plan) => plan.completed_at && selectedCharacters.has(plan.characterId))) {
        throw errorResponse("PLAN_DONE", "Reopen completed plans before importing changes.", 409);
      }
      const updates = plans.flatMap((plan) => {
        const character = preview.characters.find((row) => row.characterId === plan.characterId);
        if (character === undefined || !selected.has(plan.id)) return [];
        const current = json({ level: character.level, ascension: character.ascension, talents: character.talents });
        return [database.prepare(`UPDATE character_plans SET
          target = CASE WHEN intent_tier = 'wishlist' AND current = target THEN ?1 ELSE target END,
          current = ?1, updated_at = ?2 WHERE id = ?3 AND user_id = ?4`).bind(current, timestamp, plan.id, user.id)];
      });
      const existingCharacterIds = new Set(plans.map((plan) => plan.characterId));
      const planIdsByCharacter = new Map(plans.map((plan) => [plan.characterId, plan.id]));
      const additions = preview.characters.flatMap((character, index) => {
        if (existingCharacterIds.has(character.characterId) || !selectedCharacters.has(character.characterId)) return [];
        const planId = `enka:${input.previewId}:${character.characterId}`;
        planIdsByCharacter.set(character.characterId, planId);
        const current = { level: character.level, ascension: character.ascension, talents: character.talents };
        return [database.prepare("INSERT INTO character_plans (id, user_id, character_id, source, priority, intent_tier, order_index, current, target, created_at, updated_at) VALUES (?, ?, ?, 'enka', 'Next', 'wishlist', ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING").bind(planId, user.id, character.characterId, plans.length + index, json(current), json(current), timestamp, timestamp)];
      });
      const knownWeapons = new Map((await all<{ id: string; rarity: number }>(database.prepare("SELECT id, rarity FROM weapons"))).filter((weapon) => isSupportedWeaponRarity(weapon.rarity)).map((weapon) => [weapon.id, weapon]));
      const weaponAdds = imported.weapons.flatMap((weapon) => {
        const planId = planIdsByCharacter.get(weapon.equippedCharacterId);
        if (!selectedCharacters.has(weapon.equippedCharacterId) || planId === undefined || !knownWeapons.has(weapon.itemId)) return [];
        const instanceId = enkaWeaponInstanceId(input.previewId, weapon.equippedCharacterId, weapon.itemId);
        const current = json({ level: weapon.level, ascension: weapon.ascension });
        return [
          database.prepare("INSERT INTO owned_weapon_instances (id, user_id, weapon_id, current, target, level, ascension, refinement, equipped_character_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING").bind(instanceId, user.id, weapon.itemId, current, current, weapon.level, weapon.ascension, weapon.refinement, weapon.equippedCharacterId, timestamp, timestamp),
          database.prepare("UPDATE character_plans SET target_weapon_instance_id = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(instanceId, timestamp, planId, user.id),
        ];
      });
      await writeChanges(database, user, [...updates, ...additions, ...weaponAdds, database.prepare("UPDATE enka_previews SET applied_at = ? WHERE id = ? AND user_id = ? AND applied_at IS NULL").bind(timestamp, input.previewId, user.id)], revision);
      return withBootstrap(user);
    },
    estimates,
    dataStatus: async () => ({ providers: await all(database.prepare("SELECT provider, etag, last_modified AS lastModified, active_snapshot_id AS activeSnapshotId, last_success_at AS lastSuccessAt, last_error AS lastError FROM provider_sync_states")) }),
    updateSettings: async (user, settings) => {
      await ensureUser(user);
      if ("weeklyDomainLevel" in settings) {
        const { sourceId, level, revision } = settings.weeklyDomainLevel;
        const state = await bootstrap(user);
        const boss = state.weekly.bosses.find(row => row.sourceId === sourceId);
        if (!boss?.drops.length || boss.rate?.kind !== "trounce" ||
          (level !== null && !trounceLevels(state.settings.adventureRank).some(row => row.bossLevel === level))) {
          throw errorResponse("INVALID_DOMAIN_LEVEL", "Choose an unlocked level for this weekly domain.", 422);
        }
        await writeChanges(database, user, [database.prepare(
          "UPDATE user_settings SET preferences = json_patch(preferences, ?), updated_at = ? WHERE user_id = ?"
        ).bind(json({ weeklyDomainLevels: { [sourceId]: level } }), now(), user.id)], revision);
        return withBootstrap(user);
      }
      const columns = {
        worldLevel: "world_level", adventureRank: "adventure_rank", serverRegion: "server_region", serverTimeZone: "server_time_zone", displayTimeZone: "display_time_zone", resinPerDay: "resin_per_day", resinCap: "resin_cap", weeklyDiscountedClaims: "weekly_discounted_claims", remainingDiscountedClaims: "remaining_discounted_claims", enkaUid: "enka_uid", preferences: "preferences",
      } as const;
      const entries = Object.entries(settings).map(([key, value]) => [columns[key as keyof typeof columns], key === "preferences" ? json(value) : value] as const);
      const timestamp = now();
      const changes = [database.prepare(`UPDATE user_settings SET ${entries.map(([column]) => `${column} = ?`).join(", ")}, updated_at = ? WHERE user_id = ?`).bind(...entries.map(([, value]) => value), timestamp, user.id)];
      if (settings.remainingDiscountedClaims !== undefined) {
        changes.push(database.prepare("UPDATE user_settings SET preferences = json_set(preferences, '$.discountSetAt', ?) WHERE user_id = ?")
          .bind(timestamp, user.id));
      }
      await writeChanges(database, user, changes);
      return withBootstrap(user);
    },
  };
}
