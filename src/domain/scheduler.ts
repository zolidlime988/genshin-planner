import { resinLeftToday } from "../shared/daily-resin";
import type { Availability, DailyTask, ScheduledTaskInput } from "../shared/scheduler";

export type SchedulerConfig = Readonly<{
  startAt: string;
  serverTimeZone: string;
  resetHour?: number;
  dailyResin?: number;
  initialResin?: number;
  resinEmptyToday?: boolean;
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

export const addDays = (date: string, days: number): string => {
  const instant = new Date(`${date}T12:00:00.000Z`);
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
};

const weekday = (date: string): number => new Date(`${date}T12:00:00.000Z`).getUTCDay();

export const weekKey = (date: string, resetWeekday: number): string => {
  const distance = (weekday(date) - resetWeekday + 7) % 7;
  return addDays(date, -distance);
};

// The per-boss lock and the shared discount pool have different limits.
export function weeklyDiscountsLeft(config: Pick<SchedulerConfig, "weeklyDiscountedClaims" | "remainingDiscountedClaims">,
  checksThisWeek: readonly DailyTask[]) {
  const limit = config.weeklyDiscountedClaims ?? config.remainingDiscountedClaims ?? 0;
  const initial = Math.min(limit, config.remainingDiscountedClaims ?? limit);
  const used = checksThisWeek.reduce((sum, t) => sum + (t.checked && t.kind === "weeklyBoss" ? t.discounts : 0), 0);
  return Math.max(0, initial - used);
}

const availableOn = (availability: Availability, date: string): boolean => {
  if (availability.kind !== "domain") return true;
  const day = weekday(date);
  return day === 0 || availability.weekdays.includes(day);
};

export function scheduleQueue(queue: readonly ScheduledTaskInput[], config: SchedulerConfig): ScheduledTask[] {
  return farmCalendar(queue, config, []).schedule;
}

/** Visit available tasks in priority order each day, including other plans when a source is closed. */
export function farmCalendar(queue: readonly ScheduledTaskInput[], config: SchedulerConfig, checks: readonly DailyTask[]) {
  const start = new Date(config.startAt);
  if (Number.isNaN(start.getTime())) throw new RangeError("startAt must be a valid instant");
  const dailyResin = config.dailyResin ?? 180;
  const resinCap = config.resinCap ?? 200;
  const resetHour = config.resetHour ?? 4;
  if (resetHour < 0 || resetHour > 23) throw new RangeError("resetHour must be from 0 through 23");
  const weeklyReset = config.weeklyResetWeekday ?? 1;
  const day = gameDayKey(start, config.serverTimeZone, resetHour);
  const week = weekKey(day, weeklyReset);
  const checked = checks.filter((row) => row.checked && row.day >= week && row.day <= day);
  const doneToday = checked.filter((row) => row.day === day);
  const checkedIds = new Set(doneToday.map((row) => row.id));
  const budget = Math.min(resinCap, config.initialResin ?? dailyResin);
  const spent = doneToday.reduce((sum, row) => sum + row.resin, 0);
  const today = new Map<string, { runs: number; resin: number; discounts: number }>();
  const claims = new Map<string, number>();
  let discounts = weeklyDiscountsLeft(config, checked);
  for (const row of checked) {
    if (row.kind !== "weeklyBoss") continue;
    claims.set(row.sourceId, (claims.get(row.sourceId) ?? 0) + row.runs);
  }

  // Inventory is the only source of actual yields. Checked runs reserve today's
  // budget and weekly claims, but never remove estimated material deficits.
  let resin = resinLeftToday({ budget, spent, resinEmpty: config.resinEmptyToday ?? false });
  let date = day;
  const entries = queue.map((task) => ({
    task, remaining: task.runs,
    result: { id: task.id, canStartDate: task.runs ? "" : day, completionDate: task.runs ? "" : day, resin: 0 },
  }));
  let pending = entries.filter((entry) => entry.remaining > 0);
  for (let days = 0; pending.length && days < 3660; days++) {
    if (days > 0) {
      date = addDays(date, 1);
      resin = Math.min(resinCap, resin + dailyResin);
      if (weekday(date) === weeklyReset) {
        claims.clear();
        discounts = config.weeklyDiscountedClaims ?? 0;
      }
    }
    for (const entry of pending) {
      if (resin === 0) break;
      const { task, result } = entry;
      if (date === day && checkedIds.has(task.id)) continue;
      if (!availableOn(task.availability, date)) continue;
      const weekly = task.availability.kind === "weekly" ? task.availability : null;
      const source = weekly?.sourceId ?? task.id;
      while (entry.remaining > 0) {
        if (weekly && (claims.get(source) ?? 0) >= weekly.maxClaimsPerWeek) break;
        const discounted = weekly !== null && discounts > 0 && task.discountedResinPerRun !== undefined;
        const cost = discounted ? task.discountedResinPerRun! : task.resinPerRun;
        if (cost > resin) break;
        result.canStartDate ||= date;
        result.resin += cost;
        resin -= cost;
        if (--entry.remaining === 0) result.completionDate = date;
        if (weekly) claims.set(source, (claims.get(source) ?? 0) + 1);
        if (discounted) discounts--;
        if (date === day) {
          const row = today.get(task.id) ?? { runs: 0, resin: 0, discounts: 0 };
          row.runs++;
          row.resin += cost;
          if (discounted) row.discounts++;
          today.set(task.id, row);
        }
      }
    }
    pending = pending.filter((entry) => entry.remaining > 0);
    if (dailyResin === 0 && resin === 0) break;
  }
  // No forecast date is better than a false ETA for a zero budget or an exceptionally long queue.
  for (const entry of pending) entry.result.resin += entry.remaining * entry.task.resinPerRun;
  return { day, budget, spent, doneToday, today, schedule: entries.map((entry) => entry.result) };
}
