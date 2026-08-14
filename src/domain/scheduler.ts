import type { Availability, ScheduledTaskInput } from "../shared/scheduler";

export type SchedulerConfig = Readonly<{
  startAt: string;
  serverTimeZone: string;
  resetHour?: number;
  dailyResin?: number;
  initialResin?: number;
  resinCap?: number;
  weeklyResetWeekday?: number;
  weeklyDiscountedClaims?: number;
  remainingDiscountedClaims?: number;
}>;

export type ScheduledTask = Readonly<{
  id: string;
  canStartDate: string;
  completionDate: string;
  resin: number;
}>;

const localDateTime = (instant: Date, timeZone: string): Readonly<{ date: string; hour: number }> => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: "year" | "month" | "day" | "hour") => parts.find((part) => part.type === type)?.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
};

export const gameDayKey = (instant: Date, timeZone: string, resetHour: number): string => {
  const local = localDateTime(instant, timeZone);
  return local.hour < resetHour ? addDays(local.date, -1) : local.date;
};

const addDays = (date: string, days: number): string => {
  const instant = new Date(`${date}T12:00:00.000Z`);
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
};

const weekday = (date: string): number => new Date(`${date}T12:00:00.000Z`).getUTCDay();

const weekKey = (date: string, resetWeekday: number): string => {
  const distance = (weekday(date) - resetWeekday + 7) % 7;
  return addDays(date, -distance);
};

const availableOn = (availability: Availability, date: string): boolean => {
  if (availability.kind !== "domain") return true;
  const day = weekday(date);
  return day === 0 || availability.weekdays.includes(day);
};

export function scheduleQueue(queue: readonly ScheduledTaskInput[], config: SchedulerConfig): ScheduledTask[] {
  const start = new Date(config.startAt);
  if (Number.isNaN(start.getTime())) throw new RangeError("startAt must be a valid instant");
  const dailyResin = config.dailyResin ?? 180;
  const resinCap = config.resinCap ?? 200;
  const resetHour = config.resetHour ?? 4;
  if (resetHour < 0 || resetHour > 23) throw new RangeError("resetHour must be from 0 through 23");
  const weeklyResetWeekday = config.weeklyResetWeekday ?? 1;
  let date = gameDayKey(start, config.serverTimeZone, resetHour);
  const initialWeekKey = weekKey(date, weeklyResetWeekday);
  let resin = Math.min(resinCap, config.initialResin ?? dailyResin);
  const weeklyClaims = new Map<string, number>();
  const weeklyDiscountedClaims = new Map<string, number>();
  const scheduled: ScheduledTask[] = [];
  let elapsedDays = 0;

  const advanceDay = (): void => {
    date = addDays(date, 1);
    resin = Math.min(resinCap, resin + dailyResin);
    elapsedDays += 1;
    if (elapsedDays > 3_660) throw new RangeError("Schedule exceeds ten years; check impossible availability or resin settings");
  };

  for (const task of queue) {
    let remainingRuns = task.runs;
    let canStartDate: string | undefined;
    let taskResin = 0;
    while (remainingRuns > 0) {
      if (availableOn(task.availability, date)) {
        let completed = 0;
        while (completed < remainingRuns) {
          const key = weekKey(date, weeklyResetWeekday);
          const sourceKey = task.availability.kind === "weekly" ? `${key}:${task.availability.sourceId ?? task.id}` : key;
          if (task.availability.kind === "weekly" && (weeklyClaims.get(sourceKey) ?? 0) >= task.availability.maxClaimsPerWeek) break;
          const discountLimit = key === initialWeekKey ? (config.remainingDiscountedClaims ?? config.weeklyDiscountedClaims ?? 0) : (config.weeklyDiscountedClaims ?? 0);
          const discountAvailable = task.availability.kind === "weekly"
            && task.discountedResinPerRun !== undefined
            && (weeklyDiscountedClaims.get(key) ?? 0) < discountLimit;
          const runCost = discountAvailable ? task.discountedResinPerRun! : task.resinPerRun;
          if (resin < runCost) break;
          canStartDate ??= date;
          resin -= runCost;
          taskResin += runCost;
          completed += 1;
          if (task.availability.kind === "weekly") {
            weeklyClaims.set(sourceKey, (weeklyClaims.get(sourceKey) ?? 0) + 1);
            if (discountAvailable) weeklyDiscountedClaims.set(key, (weeklyDiscountedClaims.get(key) ?? 0) + 1);
          }
        }
        remainingRuns -= completed;
      }
      if (remainingRuns > 0) advanceDay();
    }
    scheduled.push({
      id: task.id,
      canStartDate: canStartDate ?? date,
      completionDate: date,
      resin: taskResin,
    });
  }
  return scheduled;
}
