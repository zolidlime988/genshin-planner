import type { MouseEvent, ReactElement } from "react";
import type { RouteObject } from "react-router-dom";
import type { PlanStatus } from "./shared/api";

export const pagePaths = {
  Dashboard: "/",
  Characters: "/characters",
  Planner: "/planner",
  "Weekly Bosses": "/weekly-bosses",
  Inventory: "/inventory",
  Domains: "/domains",
  Bosses: "/bosses",
  Settings: "/settings",
} as const;

export type Tab = keyof typeof pagePaths;
export type PlanView = "queue" | PlanStatus;
export const statuses: readonly PlanStatus[] = ["queued", "in-progress", "done", "wishlist"];
export const plannerPath = (view: PlanView) =>
  view === "queue" ? pagePaths.Planner : `${pagePaths.Planner}/${view}`;
export const guidePath = (id: string) => `${pagePaths.Characters}/${encodeURIComponent(id)}`;

export function isPlainClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

// Keep the same shell (and bootstrap data) across routes.
export function appRoutes(element: ReactElement): RouteObject[] {
  return [
    ...Object.entries(pagePaths).map(([id, base]) => ({
      id, element,
      path: id === "Characters" ? `${base}/:characterId?` : id === "Planner" ? `${base}/:status?` : base,
    })),
    { id: "unknown", path: "*", element },
  ];
}
