import type { ApiDailyTask } from "./api";

// Keep the scheduler's order inside each group. A LINE reply also keeps Undo at hand.
export const taskPriority = (task: ApiDailyTask, recentTask?: string) =>
  task.id === recentTask ? -1 : Number(task.checked);

const sourceNames = {
  mastery: "Talent domain",
  forgery: "Weapon domain",
  eliteBoss: "World boss",
  weeklyBoss: "Weekly boss",
  experienceLey: "Ley Line · Blossom of Revelation",
  moraLey: "Ley Line · Blossom of Wealth",
};
export function activityName(task: ApiDailyTask) {
  const boss = task.kind === "weeklyBoss" || task.kind === "eliteBoss";
  const name = task.sourceName ?? (/[A-Z]/.test(task.sourceId)
    ? task.sourceId
    : task.sourceId.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));
  return sourceNames[task.kind] + (boss && !/^\d+$/.test(name) && name !== task.materialName ? ` · ${name}` : "");
}

// Forecast dates are server calendar days, not instants to be converted to another zone.
export function calendarDate(day: string, weekday = false) {
  return day
    ? new Intl.DateTimeFormat("en", {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
        ...(weekday ? { weekday: "short" } : { year: "numeric" }),
      }).format(new Date(day))
    : "Unavailable";
}

export const planStatusLabels = {
  queued: "Queued",
  "in-progress": "In Progress",
  done: "Done",
  wishlist: "Wishlist",
} as const;
