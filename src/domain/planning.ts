import type { QueueItem, QueueOrder } from "../shared/planning";

const priorityRank = { Must: 0, Next: 1, Later: 2 } as const;

export function orderQueue<T extends QueueItem>(queue: readonly T[], order: QueueOrder): T[] {
  if (order.mode === "manual") {
    const rank = new Map(order.ids.map((id, index) => [id, index]));
    return queue.map((item, index) => ({ item, index })).sort((left, right) =>
      (rank.get(left.item.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(right.item.id) ?? Number.MAX_SAFE_INTEGER) || left.index - right.index,
    ).map(({ item }) => item);
  }
  return queue.map((item, index) => ({ item, index })).sort((left, right) =>
    priorityRank[left.item.priority] - priorityRank[right.item.priority]
      || left.item.expectedResin - right.item.expectedResin
      || left.index - right.index,
  ).map(({ item }) => item);
}

export function resetQueueOrder<T extends QueueItem>(queue: readonly T[]): T[] {
  return orderQueue(queue, { mode: "automatic" });
}

export function buildNonResinChecklist(
  requirements: Readonly<Record<string, number>>,
  inventory: Readonly<Record<string, number>>,
): ReadonlyArray<Readonly<{ item: string; missing: number; blocker: true; action: string }>> {
  return Object.entries(requirements).flatMap(([item, required]) => {
    const missing = Math.max(0, required - (inventory[item] ?? 0));
    return missing === 0 ? [] : [{ item, missing, blocker: true as const, action: `Obtain ${missing} ${item} outside resin farming` }];
  });
}
