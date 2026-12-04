import { allocateInventorySequentially } from "../../domain/inventory";
import { estimateDomainRuns, estimateEliteBossRuns, estimateWeeklyBossRuns } from "../../domain/estimates";
import { estimateLeyLineRuns } from "../../domain/ley-lines";
import { orderQueue } from "../../domain/planning";
import { verifyPrereleaseAggregate } from "../../domain/prerelease";
import { calculateCharacterRequirements, calculateTalentRequirements, calculateWeaponRequirements, TALENT_REQUIREMENTS_V1 } from "../../domain/progression";
import { CAPTURED_RATE_MASTER_V1, getEliteBossRate } from "../../domain/rates";
import { gameDayKey, farmCalendar } from "../../domain/scheduler";
import { weeklySource } from "../providers/weekly-sources";
import type { MaterialInventory } from "../../shared/inventory";
import type { DailyTask, ScheduledTaskInput } from "../../shared/scheduler";
import { estimateBootstrapInputSchema, estimatesViewSchema, type EstimateBootstrapInput, type EstimatesView, type MaterialEstimateView, type MaterialSource, type ParsedEstimateBootstrapInput, type PersistedPlanEstimate, type PlanEstimateView } from "./schemas";

type Scenario = "expected" | "best" | "conservative";
type MutableInventory = Record<string, number[]>;
type FarmTask = Readonly<{
  key: string;
  kind: DailyTask["kind"];
  materialId: string;
  estimate: MaterialEstimateView;
  resinPerRun: number;
  discountedResinPerRun?: number;
  availability: ScheduledTaskInput["availability"];
}>;
type PreparedPlan = Readonly<{
  plan: PersistedPlanEstimate;
  requirements: MutableInventory;
  blockers: string[];
}>;

const vector = (values: readonly number[]): number[] => [...values];
const add = (target: MutableInventory, materialId: string, amounts: readonly number[]): void => {
  const existing = target[materialId] ?? Array<number>(amounts.length).fill(0);
  const length = Math.max(existing.length, amounts.length);
  target[materialId] = Array.from({ length }, (_, index) => (existing[index] ?? 0) + (amounts[index] ?? 0));
};
const hasNeed = (amounts: readonly number[] | undefined): boolean => amounts?.some((amount) => amount > 0) ?? false;
const total = (amounts: readonly number[] | undefined): number => amounts?.reduce((sum, amount) => sum + amount, 0) ?? 0;
const gemEquivalent = (amounts: readonly number[] | undefined): number => amounts?.reduce((sum, amount, grade) => sum + amount * 3 ** grade, 0) ?? 0;
const characterHasDelta = (plan: PersistedPlanEstimate): boolean => plan.current.level !== plan.target.level
  || plan.current.ascension !== plan.target.ascension
  || plan.current.talents.some((level, index) => level !== plan.target.talents[index]);
type PlanWeapon = NonNullable<NonNullable<PersistedPlanEstimate["weapon"]>["owned"]>;
const weaponHasDelta = (weapon: PlanWeapon | undefined): weapon is PlanWeapon => weapon !== undefined
  && (weapon.currentLevel !== weapon.targetLevel || weapon.currentAscension !== weapon.targetAscension);
const addScheduledTalentBooks = (
  requirements: MutableInventory,
  current: PersistedPlanEstimate["current"]["talents"],
  target: PersistedPlanEstimate["target"]["talents"],
  schedule: NonNullable<ParsedEstimateBootstrapInput["characterRequirements"][number]["mappings"]["talentBookSchedule"]>,
): void => {
  for (let talentIndex = 0; talentIndex < target.length; talentIndex += 1) {
    const currentLevel = current[talentIndex]!;
    const targetLevel = target[talentIndex]!;
    for (const cost of TALENT_REQUIREMENTS_V1) {
      if (cost.targetLevel <= currentLevel || cost.targetLevel > targetLevel) continue;
      const scheduled = schedule.find((entry) => entry.targetLevel === cost.targetLevel);
      if (scheduled === undefined) throw new RangeError(`No verified talent-book family for target level ${cost.targetLevel}`);
      const amount = cost.talentBook[scheduled.grade];
      if (amount <= 0) throw new RangeError(`Talent-book grade ${scheduled.grade} does not match target level ${cost.targetLevel}`);
      const vector = [0, 0, 0];
      vector[scheduled.grade] = amount;
      add(requirements, scheduled.materialId, vector);
    }
  }
};
const preparePlan = (input: ParsedEstimateBootstrapInput, plan: PersistedPlanEstimate): PreparedPlan => {
  const requirements: MutableInventory = {};
  const blockers: string[] = [];
  try {
    if (characterHasDelta(plan)) {
      const catalog = input.characterRequirements.find((row) => row.characterId === plan.characterId);
      if (catalog === undefined) return { plan, requirements, blockers: [`missing-canonical-requirements: character ${plan.characterId}`] };
      if (catalog.releaseState === "prerelease") {
        if (catalog.prerelease === undefined) return { plan, requirements, blockers: [`prerelease-unverified: ${plan.characterId} has no aggregate reconstruction`] };
        const verification = verifyPrereleaseAggregate(catalog.prerelease);
        if (verification.status === "unverified") return { plan, requirements, blockers: [`prerelease-unverified: ${verification.blocker}`] };
      }
      const character = calculateCharacterRequirements(plan.current, plan.target);
      const talents = calculateTalentRequirements(plan.current.talents, plan.target.talents);
      const map = catalog.mappings;
      add(requirements, map.characterXp, [character.characterXp]);
      add(requirements, map.mora, [character.mora + talents.mora]);
      add(requirements, map.gem, character.gem);
      if (map.bossMaterial !== undefined) add(requirements, map.bossMaterial, [character.bossMaterial]);
      add(requirements, map.localSpecialty, [character.localSpecialty]);
      add(requirements, map.enemyDrop, character.enemyDrop);
      if (map.talentBookSchedule === undefined) add(requirements, map.talentBook, talents.talentBook);
      else addScheduledTalentBooks(requirements, plan.current.talents, plan.target.talents, map.talentBookSchedule);
      add(requirements, map.talentEnemyDrop, talents.enemyDrop);
      add(requirements, map.weeklyMaterial, [talents.weeklyMaterial]);
      add(requirements, map.crown, [talents.crown]);
    }
    for (const weapon of [plan.weapon?.owned, plan.weapon?.planned]) {
      if (!weaponHasDelta(weapon)) continue;
      const weaponCatalog = input.weaponRequirements.find((row) => row.weaponId === weapon.weaponId);
      if (weaponCatalog === undefined) {
        blockers.push(`missing-canonical-requirements: weapon ${weapon.weaponId}`);
        continue;
      }
      const delta = calculateWeaponRequirements(
        { level: weapon.currentLevel, ascension: weapon.currentAscension },
        { level: weapon.targetLevel, ascension: weapon.targetAscension },
        weapon.rarity,
      );
      const weaponMap = weaponCatalog.mappings;
      add(requirements, weaponMap.weaponXp, [delta.weaponXp]);
      add(requirements, weaponMap.mora, [delta.mora]);
      add(requirements, weaponMap.domainMaterial, delta.domainMaterial);
      add(requirements, weaponMap.eliteMaterial, delta.eliteMaterial);
      add(requirements, weaponMap.enemyDrop, delta.enemyDrop);
    }
  } catch (error) {
    blockers.push(`invalid-progression: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { plan, requirements, blockers };
};

const sourceMaterials = (source: MaterialSource): string[] => {
  if (source.kind === "eliteBoss") return [source.bossMaterialId, source.gemMaterialId];
  if (source.kind === "weeklyBoss") return [source.weeklyMaterialId, ...(source.gemMaterialId === undefined ? [] : [source.gemMaterialId])];
  return [source.materialId];
};

const farmingFor = (input: ParsedEstimateBootstrapInput, missing: MaterialInventory): Readonly<{
  tasks: FarmTask[];
  materials: PlanEstimateView["materials"];
  blockers: string[];
}> => {
  const tasks: FarmTask[] = [];
  const materials: PlanEstimateView["materials"] = [];
  const blockers: string[] = [];
  const handled = new Set<string>();
  const activeEliteRate = getEliteBossRate(input.settings.worldLevel);

  for (const source of input.sources) {
    const ids = sourceMaterials(source);
    if (!ids.some((id) => hasNeed(missing[id]))) continue;
    if (ids.every((id) => handled.has(id))) continue;
    if (source.kind === "eliteBoss" && !hasNeed(missing[source.bossMaterialId])) {
      const matchingNeededBoss = input.sources.some((candidate) => candidate.kind === "eliteBoss"
        && candidate.gemMaterialId === source.gemMaterialId
        && hasNeed(missing[candidate.bossMaterialId]));
      if (matchingNeededBoss || handled.has(source.gemMaterialId)) continue;
    }
    ids.forEach((id) => handled.add(id));
    if (source.kind === "nonResin") {
      const amount = total(missing[source.materialId]);
      materials.push({ materialId: source.materialId, kind: source.kind, missing: vector(missing[source.materialId] ?? []) });
      if (amount > 0) blockers.push(`Obtain ${amount} ${source.materialId} outside resin farming`);
      continue;
    }
    let estimate: MaterialEstimateView;
    let resinPerRun = 20;
    let discountedResinPerRun: number | undefined;
    let availability: ScheduledTaskInput["availability"] = { kind: "always" };
    if (source.kind === "mastery" || source.kind === "forgery") {
      const rows = source.kind === "mastery" ? CAPTURED_RATE_MASTER_V1.domainMastery : CAPTURED_RATE_MASTER_V1.domainForgery;
      const rate = rows.find((row) => row.difficulty === source.difficulty);
      if (rate === undefined) { blockers.push(`rates-not-configured: ${source.kind} difficulty ${source.difficulty}`); continue; }
      estimate = estimateDomainRuns(missing[source.materialId] ?? [], rate);
      resinPerRun = rate.resinCost;
      availability = { kind: "domain", weekdays: source.weekdays };
    } else if (source.kind === "eliteBoss") {
      if (activeEliteRate.status === "blocked") { blockers.push(`rates-not-configured: ${activeEliteRate.blocker}`); continue; }
      estimate = estimateEliteBossRuns({ bossMaterial: total(missing[source.bossMaterialId]), gemEquivalent: gemEquivalent(missing[source.gemMaterialId]) }, activeEliteRate.rate);
      resinPerRun = activeEliteRate.rate.resinCost;
    } else if (source.kind === "weeklyBoss") {
      const rate = CAPTURED_RATE_MASTER_V1.weeklyBoss.find((row) => row.adventureRank === source.adventureRank);
      if (rate === undefined) { blockers.push(`rates-not-configured: weekly boss Adventure Rank ${source.adventureRank}`); continue; }
      estimate = estimateWeeklyBossRuns({ weeklyMaterial: total(missing[source.weeklyMaterialId]), gemEquivalent: gemEquivalent(source.gemMaterialId === undefined ? undefined : missing[source.gemMaterialId]) }, rate, 0);
      resinPerRun = rate.standardResinCost;
      discountedResinPerRun = rate.discountedResinCost;
      availability = { kind: "weekly", sourceId: weeklySource(source.sourceId), maxClaimsPerWeek: 1 };
    } else {
      try {
        estimate = estimateLeyLineRuns(source.kind === "moraLey" ? "mora" : "experience", total(missing[source.materialId]), input.settings.worldLevel);
      } catch {
        blockers.push(`rates-not-configured: ${source.kind} World Level ${input.settings.worldLevel}`);
        continue;
      }
    }
    const key = source.kind === "eliteBoss" || source.kind === "weeklyBoss" ? source.sourceId : source.materialId;
    materials.push({ materialId: key, kind: source.kind, missing: ids.flatMap((id) => vector(missing[id] ?? [])), estimate });
    tasks.push({ key: source.kind === "weeklyBoss" ? source.weeklyMaterialId : key,
      kind: source.kind, materialId: ids.find((id) => hasNeed(missing[id]))!, estimate, resinPerRun,
      ...(discountedResinPerRun === undefined ? {} : { discountedResinPerRun }), availability });
  }
  for (const [materialId, amounts] of Object.entries(missing)) {
    if (hasNeed(amounts) && !handled.has(materialId)) blockers.push(`missing-canonical-source: material ${materialId}`);
  }
  return { tasks, materials, blockers };
};

const runsFor = (task: FarmTask, scenario: Scenario): number => {
  const bound = task.estimate[scenario];
  return "runs" in bound ? bound.runs : task.estimate.expected.runs;
};

const missingSource = (blocker: string) => blocker.startsWith("missing-canonical-source:");
const missingRates = (blocker: string) => blocker.startsWith("rates-not-configured:");

const grossExpected = (input: ParsedEstimateBootstrapInput, prepared: PreparedPlan): number => {
  if (prepared.blockers.length > 0) return 0;
  const farm = farmingFor(input, prepared.requirements);
  if (farm.blockers.some((blocker) => missingRates(blocker) || missingSource(blocker))) return 0;
  return farm.tasks.reduce((sum, task) => sum + runsFor(task, "expected") * task.resinPerRun, 0);
};

export function buildEstimatesView(unparsed: EstimateBootstrapInput): EstimatesView {
  const input = estimateBootstrapInputSchema.parse(unparsed);
  const prepared = input.plans.map((plan) => preparePlan(input, plan));
  const sortable = prepared.map((entry) => ({ ...entry.plan, expectedResin: grossExpected(input, entry) }));
  const orderedPlans = orderQueue(sortable, input.queue);
  const preparedById = new Map(prepared.map((entry) => [entry.plan.id, entry]));
  const ordered = orderedPlans.map((plan) => preparedById.get(plan.id)!);
  const allocation = allocateInventorySequentially(ordered.map((entry) => ({ id: entry.plan.id, requirements: entry.requirements })), input.inventory);
  const missingById = new Map(allocation.allocations.map((entry) => [entry.id, entry.missing]));
  const farms = new Map(ordered.map((entry) => [entry.plan.id, farmingFor(input, missingById.get(entry.plan.id) ?? {})]));
  const startDate = gameDayKey(new Date(input.asOf), input.settings.serverTimeZone, input.settings.resetHour);
  // Within a plan, prefer limited claims and rotating domains to always-open activities.
  const rank = { weekly: 0, domain: 1, always: 2 };
  const activities = ordered.flatMap((entry) => {
    const farm = farms.get(entry.plan.id)!;
    if (entry.blockers.length || farm.blockers.some(missingRates)) return [];
    return farm.tasks.sort((left, right) => rank[left.availability.kind] - rank[right.availability.kind])
      .map((task) => ({ task, planId: entry.plan.id, id: JSON.stringify([entry.plan.id, task.kind, task.key]) }));
  });
  const scenarioSchedules = new Map<Scenario, ReturnType<typeof farmCalendar>>();
  for (const scenario of ["expected", "best", "conservative"] as const) {
    const tasks = activities.map(({ id, task }) => ({
      id, runs: runsFor(task, scenario), resinPerRun: task.resinPerRun,
      ...(task.discountedResinPerRun === undefined ? {} : { discountedResinPerRun: task.discountedResinPerRun }),
      availability: task.availability,
    }));
    scenarioSchedules.set(scenario, farmCalendar(tasks, {
      startAt: input.asOf, serverTimeZone: input.settings.serverTimeZone, resetHour: input.settings.resetHour,
      dailyResin: input.settings.resinPerDay, resinCap: input.settings.resinCap,
      weeklyDiscountedClaims: input.settings.weeklyDiscountedClaims,
      remainingDiscountedClaims: input.settings.remainingDiscountedClaims,
    }, input.checks));
  }
  const expected = scenarioSchedules.get("expected")!;
  const today = {
    day: startDate, budget: expected.budget, spent: expected.spent,
    tasks: [...expected.doneToday, ...activities.flatMap(({ id, planId, task }) => {
      const amount = expected.today.get(id);
      return amount ? [{ id, planId, day: startDate, kind: task.kind, materialId: task.materialId,
        sourceId: task.availability.kind === "weekly" ? task.availability.sourceId ?? task.key : task.key,
        ...amount, checked: false }] : [];
    })],
  };
  const owners = new Map(activities.map(({ id, planId }) => [id, planId]));
  const views: PlanEstimateView[] = [];
  for (const entry of ordered) {
    const missing = missingById.get(entry.plan.id) ?? {};
    const farm = farms.get(entry.plan.id)!;
    const blockers = [...entry.blockers, ...farm.blockers];
    const scheduleFor = (scenario: Scenario) => scenarioSchedules.get(scenario)!.schedule.filter((task) => owners.get(task.id) === entry.plan.id && task.resin > 0);
    const expectedSchedule = scheduleFor("expected");
    const incomplete = entry.blockers.length > 0 || farm.blockers.some((blocker) => missingRates(blocker) || missingSource(blocker));
    const hasUnscheduledRuns = expectedSchedule.some((row) => !row.completionDate);
    const canStartDate = expectedSchedule.map((row) => row.canStartDate).filter(Boolean).sort()[0]
      ?? (incomplete || hasUnscheduledRuns ? "" : startDate);
    const completionDate = incomplete || hasUnscheduledRuns ? ""
      : expectedSchedule.map((row) => row.completionDate).sort().at(-1) ?? startDate;
    if (hasUnscheduledRuns) blockers.push("Increase the daily Resin budget to forecast this plan.");
    const resin = Object.fromEntries((["expected", "best", "conservative"] as const).map((scenario) => [scenario, scheduleFor(scenario).reduce((sum, task) => sum + task.resin, 0)])) as PlanEstimateView["resin"];
    views.push({ id: entry.plan.id, characterId: entry.plan.characterId, priority: entry.plan.priority, requirements: entry.requirements, allocation: { missing }, materials: farm.materials, resin, blockers, canStartDate, completionDate });
  }
  const totals = {
    resin: {
      expected: views.reduce((sum, plan) => sum + plan.resin.expected, 0),
      best: views.reduce((sum, plan) => sum + plan.resin.best, 0),
      conservative: views.reduce((sum, plan) => sum + plan.resin.conservative, 0),
    },
    blockers: views.flatMap((plan) => plan.blockers.map((blocker) => `${plan.id}: ${blocker}`)),
    completionDate: views.some((plan) => !plan.completionDate) ? "" : views.map((plan) => plan.completionDate).sort().at(-1) ?? startDate,
  };
  return estimatesViewSchema.parse({ today, queue: { mode: input.queue.mode, ids: ordered.map((entry) => entry.plan.id) }, plans: views, totals });
}
