import { describe, expect, test } from "vitest";

import { farmCalendar, scheduleQueue } from "./scheduler";
import type { DailyTask, ScheduledTaskInput } from "../shared/scheduler";

describe("calendar scheduler", () => {
  test("fills a closed domain's day with available tasks without losing priority the next day", () => {
    const config = { startAt: "2026-08-10T04:00:00+07:00", serverTimeZone: "Asia/Bangkok", dailyResin: 60 };
    const queue: ScheduledTaskInput[] = [
      { id: "tuesday", runs: 2, resinPerRun: 20, availability: { kind: "domain", weekdays: [2] } },
      { id: "first-ley", runs: 1, resinPerRun: 20, availability: { kind: "always" } },
      { id: "second", runs: 4, resinPerRun: 20, availability: { kind: "always" } },
    ];
    const result = farmCalendar(queue, config, []);
    expect([...result.today].map(([key, t]) => [key, t.runs])).toEqual([["first-ley", 1], ["second", 2]]);
    expect(result.schedule.map((t) => t.completionDate)).toEqual(["2026-08-11", "2026-08-10", "2026-08-12"]);
    const paused = farmCalendar(queue, { ...config, dailyResin: 0 }, []);
    expect(paused.schedule[0]).toMatchObject({ resin: 40, completionDate: "" });
    expect(paused.today.size).toBe(0);
  });

  test("emptying today preserves checked costs and defers runs without carrying unused Resin", () => {
    const checked: DailyTask = { id: "done", day: "2026-08-10", planId: "p", sourceId: "a", materialId: "book",
      kind: "mastery", checked: true, runs: 7, resin: 140, discounts: 0 };
    const result = farmCalendar([
      { id: "ley", runs: 10, resinPerRun: 20, availability: { kind: "always" } },
    ], { startAt: "2026-08-10T12:00:00+07:00", serverTimeZone: "Asia/Bangkok", resinEmptyToday: true }, [checked]);
    expect(result).toMatchObject({ budget: 180, spent: 140, doneToday: [checked] });
    expect(result.today.size).toBe(0);
    expect(result.schedule[0]).toMatchObject({ canStartDate: "2026-08-11", completionDate: "2026-08-12", resin: 200 });
  });

  test("retains weekly claims after the daily reset and restores the discount on Monday", () => {
    const checked: DailyTask = { id: "old", planId: "closed", kind: "weeklyBoss", day: "2026-08-10",
      sourceId: "A", materialId: "drop", checked: true, runs: 1, resin: 30, discounts: 1 };
    const queue: ScheduledTaskInput[] = ["A", "B"].map((id) => ({
      id, runs: 1, resinPerRun: 60, discountedResinPerRun: 30, availability: { kind: "weekly", sourceId: id, maxClaimsPerWeek: 1 },
    }));
    const view = (at: string) => farmCalendar(queue, { serverTimeZone: "Asia/Bangkok", startAt: at, weeklyDiscountedClaims: 1 }, [checked]);
    expect(view("2026-08-11T03:59:59+07:00").spent).toBe(30);
    const after = view("2026-08-11T04:00:00+07:00");
    expect(after.spent).toBe(0);
    expect(after.today.has("A")).toBe(false);
    expect(after.today.get("B")?.resin).toBe(60);
    expect(view("2026-08-17T04:00:00+07:00").today.get("A")?.resin).toBe(30);
  });
  test("carries resin and schedules strict queue completion on domain weekdays plus Sunday", () => {
    expect(scheduleQueue([
      { id: "first", runs: 10, resinPerRun: 20, availability: { kind: "always" } },
      { id: "domain", runs: 3, resinPerRun: 20, availability: { kind: "domain", weekdays: [3] } },
    ], {
      startAt: "2026-08-09T21:00:00.000Z",
      serverTimeZone: "Asia/Bangkok",
      resetHour: 4,
      dailyResin: 180,
      initialResin: 180,
      resinCap: 200,
      weeklyResetWeekday: 1,
    })).toEqual([
      { id: "first", canStartDate: "2026-08-10", completionDate: "2026-08-11", resin: 200 },
      { id: "domain", canStartDate: "2026-08-12", completionDate: "2026-08-12", resin: 60 },
    ]);
  });

  test("Sunday is available for every rotating domain even when omitted", () => {
    const result = scheduleQueue([
      { id: "sunday", runs: 1, resinPerRun: 20, availability: { kind: "domain", weekdays: [2, 5] } },
    ], {
      startAt: "2026-08-15T21:00:00.000Z",
      serverTimeZone: "Asia/Bangkok",
      initialResin: 20,
    });
    expect(result[0]?.completionDate).toBe("2026-08-16");
  });

  test("enforces a specific weekly boss claim limit across Monday reset boundaries", () => {
    const result = scheduleQueue([
      { id: "weekly", runs: 2, resinPerRun: 30, availability: { kind: "weekly", maxClaimsPerWeek: 1 } },
    ], {
      startAt: "2026-08-09T21:00:00.000Z",
      serverTimeZone: "Asia/Bangkok",
      initialResin: 180,
      weeklyResetWeekday: 1,
    });
    expect(result[0]).toEqual({ id: "weekly", canStartDate: "2026-08-10", completionDate: "2026-08-17", resin: 60 });
  });

  test("uses 180 resin per day by default", () => {
    const result = scheduleQueue([
      { id: "default", runs: 10, resinPerRun: 20, availability: { kind: "always" } },
    ], { startAt: "2026-08-10T04:00:00+07:00", serverTimeZone: "Asia/Bangkok" });
    expect(result[0]?.completionDate).toBe("2026-08-11");
  });

  test.each([
    ["2026-08-10T03:59:00+07:00", "2026-08-09"],
    ["2026-08-10T04:00:00+07:00", "2026-08-10"],
    ["2026-08-10T04:01:00+07:00", "2026-08-10"],
  ])("derives the game day around the server reset at %s", (startAt, expectedDate) => {
    const result = scheduleQueue([{ id: "boundary", runs: 1, resinPerRun: 20, availability: { kind: "always" } }], {
      startAt, serverTimeZone: "Asia/Bangkok", resetHour: 4, initialResin: 20,
    });
    expect(result[0]?.completionDate).toBe(expectedDate);
  });

  test.each([
    ["2026-03-08T10:59:00.000Z", "2026-03-07"],
    ["2026-03-08T11:00:00.000Z", "2026-03-08"],
    ["2026-03-08T11:01:00.000Z", "2026-03-08"],
    ["2026-11-01T11:59:00.000Z", "2026-10-31"],
    ["2026-11-01T12:00:00.000Z", "2026-11-01"],
    ["2026-11-01T12:01:00.000Z", "2026-11-01"],
  ])("uses America/Los_Angeles local wall-clock reset across DST at %s", (startAt, expectedDate) => {
    const result = scheduleQueue([{ id: "dst", runs: 1, resinPerRun: 20, availability: { kind: "always" } }], {
      startAt, serverTimeZone: "America/Los_Angeles", resetHour: 4, initialResin: 20,
    });
    expect(result[0]?.completionDate).toBe(expectedDate);
  });

  test("consumes one global weekly discount pool across strict queue order", () => {
    const result = scheduleQueue([
      { id: "first", runs: 2, resinPerRun: 60, discountedResinPerRun: 30, availability: { kind: "weekly", maxClaimsPerWeek: 99 } },
      { id: "second", runs: 2, resinPerRun: 60, discountedResinPerRun: 30, availability: { kind: "weekly", maxClaimsPerWeek: 99 } },
    ], { startAt: "2026-08-10T04:00:00+07:00", serverTimeZone: "Asia/Bangkok", initialResin: 300, resinCap: 300, weeklyDiscountedClaims: 3 });
    expect(result.map(({ id, resin }) => ({ id, resin }))).toEqual([{ id: "first", resin: 60 }, { id: "second", resin: 90 }]);
  });

  test("resets the global weekly discount pool at the weekly reset", () => {
    const result = scheduleQueue([
      { id: "across-reset", runs: 4, resinPerRun: 60, discountedResinPerRun: 30, availability: { kind: "weekly", maxClaimsPerWeek: 3 } },
    ], { startAt: "2026-08-10T04:00:00+07:00", serverTimeZone: "Asia/Bangkok", initialResin: 300, resinCap: 300, weeklyDiscountedClaims: 3 });
    expect(result[0]).toMatchObject({ completionDate: "2026-08-17", resin: 120 });
  });

  test("keeps weekly claim caps separate for distinct boss sources in the same week", () => {
    const result = scheduleQueue([
      { id: "dvalin", runs: 1, resinPerRun: 60, availability: { kind: "weekly", sourceId: "dvalin", maxClaimsPerWeek: 1 } },
      { id: "andrius", runs: 1, resinPerRun: 60, availability: { kind: "weekly", sourceId: "andrius", maxClaimsPerWeek: 1 } },
    ], { startAt: "2026-08-10T04:00:00+07:00", serverTimeZone: "Asia/Bangkok", initialResin: 120 });
    expect(result.map(({ completionDate }) => completionDate)).toEqual(["2026-08-10", "2026-08-10"]);
  });

  test("shares a weekly claim cap across repeated tasks for the same source", () => {
    const result = scheduleQueue([
      { id: "dvalin-first", runs: 1, resinPerRun: 60, availability: { kind: "weekly", sourceId: "dvalin", maxClaimsPerWeek: 1 } },
      { id: "dvalin-second", runs: 1, resinPerRun: 60, availability: { kind: "weekly", sourceId: "dvalin", maxClaimsPerWeek: 1 } },
    ], { startAt: "2026-08-10T04:00:00+07:00", serverTimeZone: "Asia/Bangkok", initialResin: 120 });
    expect(result.map(({ completionDate }) => completionDate)).toEqual(["2026-08-10", "2026-08-17"]);
  });
});
