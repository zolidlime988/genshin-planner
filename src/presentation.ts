import type { ApiInventoryItem, ApiQueueItem, BootstrapResponse, CatalogResponse } from "./shared/api";
import type { CollectionFilterOption, CollectionSortOption } from "./useCollection";
import { CRYO_TRAVELER_CHARACTER_ID, isGenericTravelerId, parseTravelerProfileId } from "./shared/traveler";

export const sum = (amounts: readonly number[]): number => amounts.reduce((total, amount) => total + amount, 0);
export const formatNumber = (value: number): string => value.toLocaleString("en-US");
export function releaseLabel(character: Pick<ApiQueueItem, "releaseState" | "version" | "releaseVersion">): string {
  if (character.releaseState === "prerelease") return `Prerelease · v${character.version}`;
  const label = character.releaseState === "archived" ? "Archived" : "Released";
  return character.releaseVersion ? `${label} · v${character.releaseVersion}` : label;
}
export const sourceLabel = (plan: ApiQueueItem): string => {
  const label = releaseLabel(plan);
  return plan.releaseState === "released" && plan.source.placeholder ? `${label} · Placeholder data` : label;
};
export const materialName = (item: ApiInventoryItem): string => item.kind === "experience" ? "Character EXP points" : item.kind === "weapon-xp" ? "Weapon EXP points" : item.name;
const materialKindLabels = new Map([
  ["boss-drop", "Boss Material"], ["weekly-drop", "Weekly Boss Material"], ["local-specialty", "Local Specialty"],
  ["gem", "Ascension Gem"], ["enemy-drop", "Enemy Drop"], ["talent-book", "Talent Book"], ["crown", "Talent Material"],
  ["weapon-domain", "Weapon Ascension"], ["weapon-ascension", "Weapon Ascension"],
  ["experience", "Character EXP"], ["weapon-xp", "Weapon EXP"], ["currency", "Currency"],
]);
export const materialKindLabel = (kind: string): string => materialKindLabels.get(kind) ?? (kind.replaceAll("-", " ") || "Material");
const materialGrades = new Map([
  ["gem", ["Sliver", "Fragment", "Chunk", "Gemstone"]],
  ["talent-book", ["Teachings", "Guide", "Philosophies"]],
]);
export const gradeName = (kind: string, index: number) => materialGrades.get(kind)?.[index] ?? `Grade ${index + 1}`;

// Both the plan overview and its grade breakdown use the estimator's per-plan shortages.
export function outsideResinNeed(blocker: string) {
  const match = /^Obtain (\d+(?:\.\d+)?) (\S+) outside resin farming$/.exec(blocker);
  if (!match?.[2]) return null;
  return { materialId: match[2], amount: Number(match[1]) };
}

export type Shortage = {
  materialId: string;
  name: string;
  amount: number;
  item: ApiInventoryItem | undefined;
};
export type PendingBoss = {
  materialId: string;
  name: string;
  status: string;
  pricing: string;
};

export function planBlockers(plan: ApiQueueItem, inventory: readonly ApiInventoryItem[]) {
  const { blocker: priority, hasEstimate } = resinForecast(plan);
  const { blockers } = plan.estimate;
  const materials: Shortage[] = [];
  const bosses: PendingBoss[] = [];
  const messages = new Set<string>();

  for (const blocker of new Set(priority ? [priority, ...blockers] : blockers)) {
    const need = outsideResinNeed(blocker);
    if (need) {
      const item = inventory.find((row) => row.materialId === need.materialId);
      const name = item ? materialName(item) : need.materialId.replaceAll("-", " ");
      materials.push({ ...need, item, name });
      continue;
    }
    const pending = /^boss-schedule-pending: (eliteBoss|weeklyBoss) (\S+)$/.exec(blocker);
    if (pending?.[2]) {
      const materialId = pending[2];
      const item = inventory.find((row) => row.materialId === materialId);
      const weekly = pending[1] === "weeklyBoss";
      const rate = weekly ? "standard weekly boss claim costs" : "Boss Material rates";
      bosses.push({
        materialId,
        name: item ? materialName(item) : materialId.replaceAll("-", " "),
        status: weekly ? "Weekly boss pending" : "Boss pending",
        pricing: hasEstimate ? `The Resin estimate uses ${rate}.` : "Resin cost unavailable.",
      });
      continue;
    }
    messages.add(blockerMessage(blocker, inventory));
  }
  return { materials, bosses, messages: [...messages] };
}

function blockerMessage(blocker: string, inventory: readonly ApiInventoryItem[]): string {
  if (/^missing-canonical-requirements: character \S+$/.test(blocker)) return "Planner has no validated material costs for this character yet.";
  if (/^missing-canonical-requirements: weapon \S+$/.test(blocker)) return "Planner has no validated material costs for the selected weapon yet.";
  if (blocker.startsWith("prerelease-unverified:")) return "Prerelease requirements are not verified yet. Data may change.";
  const missingRate = /^rates-not-configured: (.+)$/.exec(blocker)?.[1];
  if (missingRate) return `Rates unavailable · ${missingRate.match(/^World Level \d+/)?.[0] ?? missingRate}`;
  if (blocker.startsWith("invalid-progression: ")) return blocker.replace("invalid-progression: ", "Check progress · ");
  const missingSource = blocker.match(/^missing-canonical-source: material (\S+)$/);
  if (missingSource) {
    const materialId = missingSource[1] ?? "material";
    const item = inventory.find((row) => row.materialId === materialId);
    return `A farming source is not verified for ${item ? materialName(item) : materialId.replaceAll("-", " ")}.`;
  }
  return inventory.reduce((text, item) => text.replaceAll(item.materialId, materialName(item)), blocker);
}

// The completion dialog is a selection label, so keep its summary non-interactive.
export function reviewBlockers(plan: ApiQueueItem, inventory: readonly ApiInventoryItem[]) {
  const { materials, bosses, messages } = planBlockers(plan, inventory);
  const outside = materials.map(({ name, amount }) => `${name} ×${formatNumber(amount)}`);
  return [
    ...messages,
    ...(outside.length ? [`Outside Resin · ${outside.join(", ")}`] : []),
    ...bosses.map(({ name, status, pricing }) => `${status} · ${name}. ${pricing}`),
  ];
}

export const compareText = (left: string, right: string): number => left.localeCompare(right, "en", { numeric: true, sensitivity: "base" });
const versionParts = (version: string): ReadonlyArray<number> => version.match(/\d+/g)?.map(Number) ?? [];
const compareVersion = (left: string, right: string): number => {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const compared = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (compared !== 0) return compared;
  }
  return 0;
};
const compareReleaseVersion = (leftVersion: string | null, rightVersion: string | null, direction: 1 | -1): number => {
  if (leftVersion === rightVersion) return 0;
  if (!leftVersion) return 1;
  if (!rightVersion) return -1;
  return direction * compareVersion(leftVersion, rightVersion);
};
const releaseSortBy = <T,>(versionOf: (row: T) => string | null): ReadonlyArray<CollectionSortOption<T>> => [
  { value: "version-desc", label: "Release version · Newest", compare: (left, right) => compareReleaseVersion(versionOf(left), versionOf(right), -1) },
  { value: "version-asc", label: "Release version · Oldest", compare: (left, right) => compareReleaseVersion(versionOf(left), versionOf(right), 1) },
];
export const releaseSortOptions = releaseSortBy((row: Pick<ApiQueueItem, "releaseVersion">) => row.releaseVersion ?? null);
const planProgress = ({current, target, weapon}: ApiQueueItem): number =>
  (current.level + current.ascension + sum(current.talents) + (weapon ? weapon.currentLevel + weapon.currentAscension : 0))
  / (target.level + target.ascension + sum(target.talents) + (weapon ? weapon.targetLevel + weapon.targetAscension : 0));
export const planSearchText = (plan: ApiQueueItem): string => [plan.name, plan.roleLabel, plan.priority, plan.weapon?.name, releaseLabel(plan), ...plan.estimate.blockers].filter(Boolean).join(" ");
export const planSortOptions: ReadonlyArray<CollectionSortOption<ApiQueueItem>> = [
  // The bootstrap response already follows the scheduler's queue order.
  { value: "queue", label: "Queue order", compare: () => 0 },
  { value: "name-asc", label: "Name · A to Z", compare: (left, right) => compareText(left.name, right.name) },
  { value: "name-desc", label: "Name · Z to A", compare: (left, right) => compareText(right.name, left.name) },
  ...releaseSortOptions,
  { value: "resin-asc", label: "Remaining Resin · Lowest", compare: (left, right) => left.estimate.expectedResin - right.estimate.expectedResin },
  { value: "resin-desc", label: "Remaining Resin · Highest", compare: (left, right) => right.estimate.expectedResin - left.estimate.expectedResin },
  { value: "level-desc", label: "Current level · Highest", compare: (left, right) => right.current.level - left.current.level },
  { value: "level-asc", label: "Current level · Lowest", compare: (left, right) => left.current.level - right.current.level },
  { value: "progress-desc", label: "Progress · Highest", compare: (left, right) => planProgress(right) - planProgress(left) },
  { value: "progress-asc", label: "Progress · Lowest", compare: (left, right) => planProgress(left) - planProgress(right) },
];
export function planFilterOptions(plans: ReadonlyArray<ApiQueueItem>): ReadonlyArray<CollectionFilterOption<ApiQueueItem>> {
  const roles = [...new Set(plans.map((plan) => plan.roleLabel?.trim()).filter((role): role is string => Boolean(role)))].sort(compareText);
  return [
    ...(["Must", "Next", "Later"] as const).map((priority) => ({ value: `priority:${priority}`, label: priority, group: "Intent", matches: (plan: ApiQueueItem) => plan.priority === priority })),
    ...roles.map((role) => ({ value: `role:${role}`, label: role, group: "Role tags", matches: (plan: ApiQueueItem) => plan.roleLabel === role })),
    { value: "release:released", label: "Released", group: "Release state", matches: (plan) => plan.releaseState === "released" },
    { value: "release:prerelease", label: "Prerelease", group: "Release state", matches: (plan) => plan.releaseState === "prerelease" },
    { value: "state:blocked", label: "Blocked", group: "Planning state", matches: (plan) => plan.estimate.blockers.length > 0 },
    { value: "state:ready", label: "Ready to mark done", group: "Planning state", matches: (plan) => plan.ready },
    { value: "state:missing-weapon", label: "Missing weapon", group: "Planning state", matches: (plan) => plan.weapon === null },
    { value: "state:changed", label: "Requirements changed", group: "Planning state", matches: (plan) => Boolean(plan.changeMarker) },
  ];
}

export const catalogCharacters = (rows: CatalogResponse["characters"]) => rows.filter((row) =>
  row.releaseState !== "archived" && !isGenericTravelerId(row.id) && (!parseTravelerProfileId(row.id) || row.id === CRYO_TRAVELER_CHARACTER_ID));
export type CatalogCharacter = CatalogResponse["characters"][number];
export const catalogSort: ReadonlyArray<CollectionSortOption<CatalogCharacter>> = [
    { value: "name-asc", label: "Name · A to Z", compare: (left, right) => compareText(left.name, right.name) },
    { value: "name-desc", label: "Name · Z to A", compare: (left, right) => compareText(right.name, left.name) },
    ...releaseSortBy((row: CatalogCharacter) => row.releaseState === "prerelease" ? row.version : row.releaseVersion ?? null),
  ];
export const catalogFilters: ReadonlyArray<CollectionFilterOption<CatalogCharacter>> = [
    { value: "release:released", label: "Released", group: "Release state", matches: (row) => row.releaseState === "released" },
    { value: "release:prerelease", label: "Prerelease", group: "Release state", matches: (row) => row.releaseState === "prerelease" },
  ];

export type CatalogWeapon = CatalogResponse["weapons"][number];

// The 7.3 beta pairings use Lunaris IDs, which are stable across display-name changes.
// https://gamesandchill.com/en/leaks/genshin-impact-7-3-leak-adds-english-beta-entries-for-anastasya-danica-and-three-weapons/
const signatureWeaponIds = new Map([
  ["10000149", "15517"], // Anastasya · Silverdawn
  ["10000147", "12517"], // Danica · Torrents of Spring
]);

export function planWeaponChoices(weapons: readonly CatalogWeapon[], characterId: string) {
  const signatureId = signatureWeaponIds.get(characterId);
  const signature = weapons.find((weapon) => weapon.id === signatureId);
  const remaining = weapons.filter((weapon) => weapon.id !== signatureId).sort((a, b) => compareText(a.name, b.name));
  return {
    signature,
    prerelease: remaining.filter((weapon) => weapon.source.channel === "prerelease"),
    other: remaining.filter((weapon) => weapon.source.channel !== "prerelease"),
  };
}

export const allPlans = (data: BootstrapResponse) => [...data.queue, ...data.inactivePlans];
export function budgetDayCount(resin: number, perDay: number) {
  return perDay > 0 ? Math.ceil(resin / perDay) : null;
}
export function budgetDays(resin: number, perDay: number) {
  const days = budgetDayCount(resin, perDay);
  return days !== null ? `≈ ${days} Resin-budget days at ${formatNumber(perDay)}/day`
    : "Set a daily Resin budget to estimate days";
}
export function resinForecast(plan: ApiQueueItem) {
  const { blockers, expectedResin } = plan.estimate;
  const hardBlocker = blockers.find((blocker) => /^(missing-canonical-requirements|prerelease-unverified|invalid-progression|rates-not-configured|Progression data is unverified|Selected weapon progress is unavailable)/.test(blocker));
  const missingSource = blockers.find((blocker) => blocker.startsWith("missing-canonical-source:"));
  return {
    blocker: hardBlocker ?? missingSource,
    pendingBoss: blockers.find((blocker) => blocker.startsWith("boss-schedule-pending:")),
    hasEstimate: !hardBlocker && (!missingSource || expectedResin > 0),
  };
}
