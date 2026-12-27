import type { DailyTask } from "./scheduler";
import type { WeeklyConversion } from "./inventory";
import type { Priority } from "./planning";
import type { CharacterProgress, WeaponDisplay } from "./progression";

export type Account = Readonly<{ id: string; displayName: string; provider: "LINE" | "DEV"; role: "admin" | "user" }>;
export type OfficialAccount = Readonly<{ displayName: string; basicId: string; webhook: "active" | "off" | "wrong-url" }>;
export type NotificationSettings = Readonly<{
  configured: boolean; friend: boolean; enabled: boolean; time: string; nextAt: number | null;
  last: { day: string; status: string } | null;
}>;
export type ApiSettings = Readonly<{ worldLevel: number; adventureRank: number; serverRegion: string; serverTimeZone: string; displayTimeZone: string; resinPerDay: number; resinCap: number; weeklyDiscountedClaims: number; remainingDiscountedClaims: number; enkaUid: string | null }>;
export type PlanStatus = "wishlist" | "queued" | "in-progress" | "done";
export type PlanAction = "start" | "complete" | "complete-ready" | "undo" | "reopen";
export type ApiDailyTask = DailyTask & Readonly<{ materialName: string; imageUrl: string | null; sourceName?: string }>;
export type EliteMaterial = Pick<ApiInventoryItem, "materialId" | "name" | "kind" | "imageUrl">;
export type WeeklyBoss = Readonly<{
  sourceId: string;
  name: string;
  artwork: string | null;
  drops: readonly Pick<ApiInventoryItem, "materialId" | "name" | "imageUrl">[];
  rate?: Readonly<{ kind: "trounce" | "andrius"; bossLevel: number; mean: number; automatic: boolean }> | null;
  claim?: Pick<DailyTask, "id" | "day" | "resin" | "drops" | "bossLevel">;
}>;
export type WeeklyOverview = Readonly<{
  start: string; reset: string; discountsLeft: number;
  discountedCost: number; standardCost: number;
  bosses: readonly WeeklyBoss[];
}>;
export type ApiQueueItem = Readonly<{
  status: PlanStatus;
  ready: boolean;
  completedAt: string | null;
  id: string; characterId: string; name: string; imageUrl: string | null; releaseState: "released" | "prerelease" | "archived"; version: string; releaseVersion: string | null; source: ApiSourceMetadata; changeMarker: string | null; priority: Priority; orderIndex: number; roleLabel: string | null; current: CharacterProgress; target: CharacterProgress; weapon: WeaponDisplay | null;
  estimate: Readonly<{
    expectedResin: number; bestResin: number; conservativeResin: number; blockers: ReadonlyArray<string>;
    canStartDate: string; completionDate: string; allocationMissing: Readonly<Record<string, ReadonlyArray<number>>>;
    allocationRequired?: Readonly<Record<string, ReadonlyArray<number>>>;
    allocationCrafted?: Readonly<Record<string, ReadonlyArray<number>>>;
    weeklyConversions?: readonly WeeklyConversion[];
    moraRequired?: number;
  }>;
}>;
export type ApiInventoryItem = Readonly<{ materialId: string; name: string; kind: string; imageUrl: string | null; owned: ReadonlyArray<number>; needed: ReadonlyArray<number>; crafted?: ReadonlyArray<number>; source: ApiSourceMetadata }>;
export type BootstrapResponse = Readonly<{
  revision: number;
  weekly: WeeklyOverview;
  undoMaterialPlanId?: string;
  inactivePlans: ReadonlyArray<ApiQueueItem>;
  today: Readonly<{ day: string; spent: number; budget: number; resinEmpty: boolean; tasks: ReadonlyArray<ApiDailyTask> }>;
  eliteMaterials?: readonly EliteMaterial[];
  user: Account; settings: ApiSettings; queueMode: "manual" | "automatic"; queue: ReadonlyArray<ApiQueueItem>; inventory: Readonly<Record<string, ReadonlyArray<number>>>; inventoryItems: ReadonlyArray<ApiInventoryItem>; estimates: Readonly<{ expectedResin: number; blockers: ReadonlyArray<string>; schedule: ReadonlyArray<Readonly<{ id: string; completionDate: string; resin: number }> > }>; dataStatus: DataStatusResponse; capturedRates: ReadonlyArray<Readonly<{ version: string; source: string; capturedAt: string; immutable: boolean; rows: ReadonlyArray<Readonly<{ family: string; key: string; payload: string }>> }>> }>;
export type ApiSourceMetadata = Readonly<{ provider: string | null; channel: "stable" | "prerelease" | null; version: string; sourceUrl: string; fetchedAt: string | null; etag: string | null; lastModified: string | null; verification: string | null; placeholder: boolean | null }>;
export type CatalogResponse = Readonly<{ characters: ReadonlyArray<Readonly<{ id: string; name: string; releaseState: "released" | "prerelease" | "archived"; version: string; releaseVersion: string | null; assetUrl: string | null; artUrl?: string | null; element?: string | null; source: ApiSourceMetadata }>>; weapons: ReadonlyArray<Readonly<{ id: string; name: string; rarity: number; weaponType: string; assetUrl: string | null; source: ApiSourceMetadata }>> }>;
export type DataStatusResponse = Readonly<{ providers: ReadonlyArray<Readonly<{ provider: string; activeSnapshotId: string | null; lastSuccessAt: string | null; lastError: string | null }>> }>;
