import { describe, expect, test } from "vitest";

import { scheduleQueue } from "./scheduler";

describe("calendar scheduler", () => {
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
