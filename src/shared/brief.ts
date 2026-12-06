import type { BootstrapResponse } from "./api";
import { activityName } from "./activity";

export const briefTimes = Array.from(
  { length: 48 },
  (_, i) => String(i >> 1).padStart(2, "0") + (i % 2 ? ":30" : ":00"),
);

export function morningBrief({ today, queue }: Pick<BootstrapResponse, "today" | "queue">) {
  const pending = today.tasks.filter((t) => !t.checked);
  const rows = pending.slice(0, 5).map((t) => ({
    material: t.materialName,
    icon: t.imageUrl,
    character: queue.find((p) => p.id === t.planId)?.name ?? t.characterName ?? "Traveler",
    activity: activityName(t),
    cost: `${t.runs} ${t.runs === 1 ? "run" : "runs"} · ${t.resin} Resin`,
  }));
  const empty = !queue.length
    ? "No active plans. Add a character to start farming."
    : today.tasks.length
      ? "All of today’s tasks are checked off."
      : "No farming available today. Check your schedule and blockers.";
  const day = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(today.day));
  return {
    day,
    rows,
    empty,
    more: pending.length - rows.length,
    summary: `${pending.length} ${pending.length === 1 ? "task" : "tasks"} · ${Math.max(0, today.budget - today.spent)} Resin left`,
  };
}
export type Brief = ReturnType<typeof morningBrief>;

export function flexMessage(brief: Brief, origin: string, icons: (string | null)[]) {
  const navy = "#182842",
    gold = "#EAC889",
    gray = "#51627A";
  const label = (text: string, size: string, color: string, bold = false) => ({
    type: "text",
    text: text.slice(0, 180) || "—",
    size,
    color,
    wrap: true,
    weight: bold ? "bold" : "regular",
  });
  const box = (contents: unknown[], spacing = "sm") => ({ type: "box", layout: "vertical", spacing, contents });
  const rows = brief.rows.map((row, i) => ({
    type: "box",
    layout: "horizontal",
    spacing: "md",
    alignItems: "center",
    contents: [
      ...(icons[i] ? [{ type: "image", url: icons[i], size: "42px", flex: 0, aspectMode: "fit" }] : []),
      box(
        [
          label(row.material, "sm", navy, true),
          label(row.character + " · " + row.activity, "xs", gray),
          label(row.cost, "xs", gray, true),
        ],
        "xs",
      ),
    ],
  }));
  return {
    type: "flex",
    altText: "Resin Runway · Morning Brief · " + (rows.length ? brief.summary : brief.empty),
    contents: {
      type: "bubble",
      size: "mega",
      header: {
        ...box([
          label("RESIN RUNWAY   /   " + brief.day, "xs", gold, true),
          label("Morning Brief", "xl", "#FFFFFF", true),
          label(brief.summary, "sm", "#FFFFFF"),
        ]),
        backgroundColor: navy,
      },
      body: box(
        [
          ...(!rows.length ? [label(brief.empty, "sm", gray)] : rows),
          ...(brief.more ? [label(`+${brief.more} more on Dashboard`, "xs", gray)] : []),
        ],
        "lg",
      ),
      footer: box([
        {
          type: "button",
          style: "primary",
          color: navy,
          action: { type: "uri", label: "Open Dashboard", uri: origin + "/" },
        },
      ]),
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
