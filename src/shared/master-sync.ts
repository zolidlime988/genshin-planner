export const masterCron = "17 */6 * * *";
export const syncCategories = ["Characters", "Weapons", "Materials", "Character costs", "Weapon costs", "Assets"] as const;
export type SyncCategory = typeof syncCategories[number];
export type SyncChange = { category: SyncCategory; action: "added" | "updated" | "archived" | "deactivated"; count: number; examples: string[] };
export type SyncRun = {
  id: string; trigger: "manual" | "scheduled"; origin: "settings" | "cron" | "cli";
  status: "queued" | "running" | "succeeded" | "failed"; result: "updated" | "unchanged" | "error" | null;
  stage: string; startedAt: string; finishedAt: string | null; liveVersion: string | null; prereleaseVersion: string | null;
  summary: SyncChange[]; error: string | null;
};
export type SyncHistory = { runs: SyncRun[]; next: string | null; latestSuccess: string | null; nextScheduledAt: string; active: SyncRun | null };
export type SyncStart = { run: SyncRun; joined: boolean };
export const isSyncActive = (r: SyncRun) => r.status === "queued" || r.status === "running";
export function nextSyncTime(after: number) {
  const time = new Date(after);
  time.setUTCHours(Math.floor(time.getUTCHours() / 6) * 6, 17, 0, 0);
  if (time.getTime() <= after) time.setUTCHours(time.getUTCHours() + 6);
  return time.toISOString();
}
