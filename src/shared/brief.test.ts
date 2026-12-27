import { describe, expect, it } from "vitest";
import { flexMessage, morningBrief, nextBrief } from "./brief";
import { gameDayKey } from "../domain/scheduler";
import type { ApiDailyTask, ApiQueueItem } from "./api";

describe("daily briefs", () => {
  const next = (at: string, zone: string, time: string, skip?: string) =>
    new Date(nextBrief(Date.parse(at), zone, time, skip)).toISOString().slice(0, 16);
  it("keeps the delivery date separate from the 04:00 server reset", () => {
    expect(next("2026-03-01T00:00Z", "Asia/Bangkok", "08:00")).toBe("2026-03-01T01:00");
    expect(next("2026-03-01T00:00Z", "Asia/Kathmandu", "08:00")).toBe("2026-03-01T02:15");
    expect(gameDayKey(new Date("2026-03-01T01:00Z"), "Europe/Paris", 4)).toBe("2026-02-28");
    expect(next("2026-03-01T01:30Z", "Asia/Bangkok", "10:00", "2026-03-01")).toBe("2026-03-02T03:00");
  });
  it("moves past a DST gap and skips a repeated slot after sending", () => {
    expect(next("2026-03-08T05:00Z", "America/New_York", "02:30")).toBe("2026-03-08T07:00");
    expect(next("2026-11-01T05:30Z", "America/New_York", "01:30", "2026-11-01")).toBe("2026-11-02T06:30");
  });
  it("distinguishes empty states and limits the card without losing the total", () => {
    const settings = { serverTimeZone: "Asia/Bangkok" };
    const today = { day: "2026-03-01", spent: 40, budget: 180, resinEmpty: false, tasks: [] };
    const queue = [{ id: "p", name: "Shenhe", status: "in-progress" } as ApiQueueItem];
    const tasks = Array.from(
      { length: 8 },
      (_, i) =>
        ({
          id: String(i),
          planId: "p",
          kind: "mastery",
          sourceId: "domain",
          runs: 1,
          materialName: String(i),
          checked: i === 0,
          resin: 20,
        }) as ApiDailyTask,
    );
    expect(morningBrief({ settings, today, queue: [] }).empty).toMatch(/No active/);
    expect(morningBrief({ settings, today, queue }).empty).toMatch(/No farming/);
    const paused = morningBrief({ settings, today: { ...today, resinEmpty: true }, queue });
    expect(paused.metrics[1]).toMatchObject({ value: 0, total: 180 });
    expect(paused.empty).toContain("Resin marked empty");
    expect(morningBrief({ settings, today: { ...today, tasks: tasks.slice(0, 1) }, queue }).empty).toMatch(
      /checked off/,
    );
    const brief = morningBrief({ settings, today: { ...today, tasks }, queue });
    const short = morningBrief({ settings, today: { ...today, tasks: tasks.slice(0, 3) }, queue });
    expect(short.rows.map(row => row.material)).toEqual(["1", "2", "0"]);
    expect(brief.rows.map((r) => r.material)).toEqual(["1", "2", "3", "4", "5"]);
    expect(brief.more).toBe(3);
    const reply = morningBrief({ settings, today: { ...today, tasks }, queue }, "0");
    expect(reply.rows[0]).toMatchObject({ material: "0", button: "Undo task" });
    expect(reply.rows).toHaveLength(5);
    const message = flexMessage(brief, "https://app.test", {
      icons: ["https://app.test/a.png"],
      portraits: ["https://app.test/b.png"],
      actions: brief.rows.map(() => "test"),
      resinAction: "empty",
    });
    expect(brief.groups).toHaveLength(1);
    expect(brief.metrics).toMatchObject([
      { value: 1, total: 8 },
      { value: 140, total: 180 },
    ]);
    expect(JSON.stringify(message)).toContain("In Progress");
    expect(JSON.stringify(message)).toContain("b.png");
    expect(JSON.stringify(message)).toContain("Resets at 04:00 · Asia/Bangkok");
    expect(message.altText).toContain("7 tasks · 140 Resin left");
    expect(JSON.stringify(message)).toContain("Shenhe");
    expect(JSON.stringify(message)).toContain("Mark task done");
    expect(JSON.stringify(message)).toContain("Empty Resin");
    expect(JSON.stringify(message)).toContain("https://app.test/?review=plan");
    expect(JSON.stringify(message)).toContain("a.png");
    expect(message.contents.footer.contents).toMatchObject([
      { layout: "horizontal", alignItems: "center", contents: [
        { action: { type: "postback", label: "Empty Resin", data: "empty" } },
        { action: { type: "uri", label: "Mark plan as done", uri: "https://app.test/?review=plan" } },
      ] },
      { layout: "horizontal", alignItems: "center", contents: [
        { action: { type: "uri", uri: "https://app.test/inventory" } },
        { action: { type: "uri", uri: "https://app.test/" } },
      ] },
    ]);
  });
  it("keeps the LINE card usable on days with no queue or Resin actions", () => {
    const brief = morningBrief({
      today: { day: "2026-03-01", spent: 180, budget: 180, resinEmpty: false, tasks: [] },
      queue: [], settings: { serverTimeZone: "Asia/Bangkok" },
    });
    const card = flexMessage(brief, "https://app.test", { icons: [], portraits: [], actions: [], resinAction: null });
    expect(card.contents.footer.contents).toHaveLength(1);
    expect(JSON.stringify(card.contents)).not.toContain("Mark plan as done");
    expect(JSON.stringify(card.contents)).not.toContain("postback");
    expect(JSON.stringify(card.contents)).toContain("No active plans");
    expect(JSON.stringify(card.contents)).toContain("Open Dashboard");
  });
});
