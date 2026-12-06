import type { BootstrapResponse } from "./api";
import { resinLeftToday } from "./scheduler";
import { activityName, calendarDate, planStatusLabels } from "./activity";

export const briefTimes = Array.from(
  { length: 48 },
  (_, i) => String(i >> 1).padStart(2, "0") + (i % 2 ? ":30" : ":00"),
);

function metric(label: string, value: number, total: number) {
  return { label, value, total, percent: total ? Math.min(100, Math.round((value / total) * 100)) : 0 };
}

const badges = {
  queued: { color: "#3E5574", background: "#E8EEF5" },
  "in-progress": { color: "#804F0A", background: "#FCECC2" },
  done: { color: "#195D48", background: "#E1F2E7" },
  wishlist: { color: "#6A5277", background: "#F2EBF6" },
};

export function morningBrief({
  today,
  queue,
  settings,
}: Pick<BootstrapResponse, "today" | "queue"> & {
  settings: Pick<BootstrapResponse["settings"], "serverTimeZone">;
}) {
  const pending = today.tasks.filter((t) => !t.checked);
  const tasks = metric("Tasks checked", today.tasks.length - pending.length, today.tasks.length);
  const resin = metric("Resin left today", resinLeftToday(today), today.budget);
  // As on Dashboard, order by plan first and keep the scheduler's order within each plan.
  const order = new Map(queue.map((p, i) => [p.id, i]));
  const rows = pending
    .sort((a, b) => (order.get(a.planId) ?? queue.length) - (order.get(b.planId) ?? queue.length))
    .slice(0, 5)
    .map((t, index) => ({
      id: t.id,
      planId: t.planId,
      index,
      material: t.materialName,
      icon: t.imageUrl,
      activity: activityName(t),
      runs: `${t.runs} ${t.runs === 1 ? "run" : "runs"}`,
      resin: `${t.resin} Resin`,
      discounted: !!t.discounts,
    }));
  const groups = [...new Set(rows.map((r) => r.planId))].map((id) => {
    const plan = queue.find((p) => p.id === id);
    return {
      id,
      character: plan?.name ?? pending.find((t) => t.planId === id)?.characterName ?? "Traveler",
      portrait: plan?.imageUrl ?? null,
      badge: plan?.status ? { label: planStatusLabels[plan.status], ...badges[plan.status] } : null,
      rows: rows.filter((r) => r.planId === id),
    };
  });
  const empty = today.resinEmpty ? "Resin marked empty until the 04:00 reset." : !queue.length
    ? "No active plans. Add a character to start farming."
    : today.tasks.length
      ? "All of today’s tasks are checked off."
      : "No farming available today. Check your schedule and blockers.";
  return {
    date: today.day,
    day: calendarDate(today.day, true),
    reset: "Resets at 04:00 · " + settings.serverTimeZone,
    metrics: [tasks, resin],
    rows,
    groups,
    empty,
    more: pending.length - rows.length,
    summary: `${pending.length} ${pending.length === 1 ? "task" : "tasks"} · ${resin.value} Resin left`,
  };
}
export type Brief = ReturnType<typeof morningBrief>;

export type BriefAssets = {
  icons: (string | null)[];
  portraits: (string | null)[];
  actions: string[] | null;
};
export const taskHint = "Tap a task in LINE to check it off.";
export function flexMessage(brief: Brief, origin: string, assets: BriefAssets, feedback?: string) {
  const navy = "#123251",
    ink = "#1C324C",
    paper = "#FFFDF8",
    gold = "#E3BF78",
    gray = "#4C6076",
    border = "#E5D6BD";
  const text = (value: string, size: string, color = ink, bold = false) => ({
    type: "text",
    text: value.slice(0, 180) || "—",
    size,
    color,
    wrap: true,
    weight: bold ? "bold" : "regular",
  });
  const stack = (contents: unknown[], spacing = "none") => ({ type: "box", layout: "vertical", contents, spacing });
  const line = (contents: unknown[], spacing = "sm") => ({
    type: "box",
    layout: "horizontal",
    contents,
    spacing,
    alignItems: "center",
  });
  const image = (url: string, size: string) => ({ type: "image", url, size, flex: 0, aspectMode: "fit" });
  const gauges = brief.metrics.map((m) => ({
    ...stack(
      [
        text(m.label, "xs", paper, true),
        {
          type: "text",
          contents: [
            { type: "span", text: String(m.value), size: "xl", weight: "bold", color: paper },
            { type: "span", text: " / " + m.total, size: "sm", color: "#C6D4E3" },
          ],
        },
        {
          ...stack(m.percent ? [{ ...stack([]), backgroundColor: gold, width: m.percent + "%", height: "5px" }] : []),
          height: "5px",
          cornerRadius: "3px",
          backgroundColor: "#47647F",
        },
      ],
      "sm",
    ),
    flex: 1,
  }));
  const blocks = brief.groups.map((group, i) => {
    const portrait = assets.portraits[i];
    const badge = group.badge;
    const identity = line([
      ...(portrait
        ? [
            {
              ...stack([image(portrait, "34px")]),
              flex: 0,
              width: "36px",
              height: "36px",
              backgroundColor: navy,
              cornerRadius: "8px",
              borderColor: gold,
              borderWidth: "1px",
            },
          ]
        : []),
      { ...text(group.character, "md", ink, true), flex: 1 },
      ...(badge
        ? [
            {
              ...stack([text(badge.label, "xs", badge.color, true)]),
              flex: 0,
              paddingAll: "5px",
              cornerRadius: "5px",
              backgroundColor: badge.background,
            },
          ]
        : []),
    ]);
    const items = group.rows.map((row) => {
      const icon = assets.icons[row.index];
      const data = assets.actions?.[row.index];
      if (assets.actions && !data) throw new Error("Missing check action");
      return {
        ...line([
          ...(data ? [{
            ...stack([]),
            width: "17px",
            height: "17px",
            flex: 0,
            cornerRadius: "4px",
            borderWidth: "1px",
            borderColor: "#708399",
          }] : []),
          ...(icon ? [image(icon, "30px")] : []),
          {
            ...stack(
              [
                text(row.material, "sm", ink, true),
                text(row.activity, "xs", gray),
                ...(row.discounted ? [text("Discounted", "xs", "#804F0A")] : []),
              ],
              "xs",
            ),
            flex: 1,
          },
          {
            ...stack(
              [
                { ...text(row.runs, "sm", ink, true), align: "end" },
                { ...text(row.resin, "xs", gray), align: "end" },
              ],
              "xs",
            ),
            width: "63px",
            flex: 0,
          },
        ]),
        paddingStart: "9px",
        paddingTop: "10px",
        paddingBottom: "8px",
        ...(data ? { action: { type: "postback", label: "Check task", data } } : {}),
      };
    });
    return { ...stack([identity, ...items]), paddingAll: "14px", paddingBottom: "8px" };
  });
  const separator = { type: "separator", color: border };
  const uri = (label: string, path: string) => ({ type: "uri", label, uri: origin + path });
  return {
    type: "flex",
    altText: "Resin Runway · " + (feedback ?? "Morning Brief") + " · " + (blocks.length ? brief.summary : brief.empty),
    contents: {
      type: "bubble",
      size: "giga",
      header: {
        ...stack(
          [
            text("RESIN RUNWAY   /   MORNING BRIEF", "xs", gold, true),
            text("Today’s farming", "xl", paper, true),
            {
              ...line(
                [
                  gauges[0],
                  { ...stack([]), height: "60px", width: "1px", flex: 0, backgroundColor: "#47647F" },
                  gauges[1],
                ],
                "lg",
              ),
              margin: "lg",
            },
          ],
          "sm",
        ),
        backgroundColor: navy,
      },
      body: {
        ...stack([
          {
            ...stack([text("Game day · " + brief.day, "xs", gray, true), text(brief.reset, "xs", gray)], "xs"),
            backgroundColor: "#F7F1E4",
            paddingAll: "12px",
          },
          ...(feedback ? [{ ...stack([text(feedback, "sm", ink, true)]), paddingAll: "12px" }] : []),
          ...blocks.flatMap((block) => [separator, block]),
          ...(!blocks.length ? [{ ...stack([text(brief.empty, "sm", gray)]), paddingAll: "16px" }] : []),
          ...(brief.more
            ? [{ ...stack([text(`+${brief.more} more on Dashboard`, "xs", gray)]), paddingAll: "12px" }]
            : []),
          separator,
        ]),
        paddingAll: "0px",
        backgroundColor: paper,
      },
      footer: {
        ...stack(
          [
            ...(blocks.length && assets.actions ? [text(taskHint, "xs", gray)] : []),
            {
              ...text("Record drops in Inventory", "sm", "#79531B", true),
              decoration: "underline",
              action: uri("Inventory", "/inventory"),
            },
            {
              type: "button",
              style: "primary",
              color: navy,
              height: "sm",
              margin: "lg",
              action: uri("Open Dashboard", "/"),
            },
          ],
          "sm",
        ),
        backgroundColor: paper,
        paddingAll: "14px",
      },
    },
  };
}

function clock(zone: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}
export const localDay = (at: number, zone: string) => clock(zone).format(at).slice(0, 10);

// Walk real instants so repeated hours fire once and skipped slots roll forward.
export function nextBrief(at: number, zone: string, time: string, skipDay?: string) {
  const formatter = clock(zone);
  let previous = formatter.format(at);
  for (let t = Math.floor(at / 900000) * 900000 + 900000; t <= at + 3 * 86400000; t += 900000) {
    const current = formatter.format(t),
      day = current.slice(0, 10);
    if (day !== skipDay && current.slice(-5) >= time && (day !== previous.slice(0, 10) || previous.slice(-5) < time))
      return t;
    previous = current;
  }
  throw new Error("Unable to schedule Morning Brief.");
}
