import type { ApiDailyTask } from "./api";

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
  const name = /[A-Z]/.test(task.sourceId)
    ? task.sourceId
    : task.sourceId.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return sourceNames[task.kind] + (boss && !/^\d+$/.test(name) ? ` · ${name}` : "");
}
