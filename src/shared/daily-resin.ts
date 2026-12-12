// The Dashboard, Morning Brief and scheduler share this calculation without loading validation schemas in the browser.
export function resinLeftToday(day: { budget: number; spent: number; resinEmpty: boolean }): number {
  return day.resinEmpty ? 0 : Math.max(0, day.budget - day.spent);
}
