import { describe, expect, test } from "vitest";

import { allocateInventorySequentially, allocateMaterialWithCrafting, previewMaterialUse } from "./inventory";
import { gradeAmountsSchema, materialInventorySchema } from "../shared/inventory";

describe("3-to-1 crafting", () => {
  test("crafts only upward and spends exactly three lower-grade items", () => {
    expect(allocateMaterialWithCrafting([8, 0, 0], [1, 2, 0])).toEqual({
      allocated: [1, 2, 0],
      crafted: [0, 2, 0],
      missing: [0, 0, 0],
      remaining: [1, 0, 0],
    });
  });

  test("satisfies direct tiers first and crafts only surplus stock upward", () => {
    expect(allocateMaterialWithCrafting([99, 35, 7], [23, 27, 41])).toEqual({
      allocated: [23, 27, 18],
      crafted: [0, 0, 11],
      missing: [0, 0, 23],
      remaining: [1, 0, 0],
    });
  });

  test("never converts a higher-grade item downward", () => {
    expect(allocateMaterialWithCrafting([0, 1, 0], [1, 0, 0])).toEqual({
      allocated: [0, 0, 0],
      crafted: [0, 0, 0],
      missing: [1, 0, 0],
      remaining: [0, 1, 0],
    });
  });
});

test.each([1.5, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid grade amount %j at schema and direct-call boundaries", (amount) => {
  const amounts = [amount];
  expect(gradeAmountsSchema.safeParse(amounts).success).toBe(false);
  expect(() => allocateMaterialWithCrafting(amounts, [1])).toThrow(RangeError);
});

test("validates material inventory values", () => {
  expect(materialInventorySchema.safeParse({ book: [3, 1, 0] }).success).toBe(true);
  expect(() => allocateInventorySequentially([], { book: [-1] })).toThrow(RangeError);
});

test("previews only actual ingredients left after earlier plans, without spending their reservations", () => {
  const inventory = { book: [18, 1, 0], mora: [100] };
  const earlier = [{ id: "first", requirements: { book: [0, 2, 0], mora: [50] } }];
  const preview = previewMaterialUse(inventory, earlier, { book: [0, 2, 1], mora: [51], crown: [0] });
  expect(preview).toEqual({ canApply: false, materials: [
    { materialId: "book", required: [0, 2, 1], available: [15, 0, 0], spend: [15, 0, 0], crafted: [0, 2, 1], missing: [0, 0, 0] },
    { materialId: "mora", required: [51], available: [50], spend: [50], crafted: [0], missing: [1] },
  ] });
  expect(previewMaterialUse(inventory, earlier, { book: [0, 2, 1], mora: [50] }).canApply).toBe(true);
  expect(inventory).toEqual({ book: [18, 1, 0], mora: [100] });
});

test("allocates shared inventory in queue order without double-counting crafted stock", () => {
  expect(
    allocateInventorySequentially(
      [
        { id: "must", requirements: { book: [0, 1, 0] } },
        { id: "next", requirements: { book: [0, 2, 0] } },
        { id: "later", requirements: { book: [0, 1, 0] } },
      ],
      { book: [9, 0, 0] },
    ),
  ).toEqual({
    allocations: [
      { id: "must", missing: { book: [0, 0, 0] }, crafted: { book: [0, 1, 0] } },
      { id: "next", missing: { book: [0, 0, 0] }, crafted: { book: [0, 2, 0] } },
      { id: "later", missing: { book: [0, 1, 0] }, crafted: { book: [0, 0, 0] } },
    ],
    remainingInventory: { book: [0, 0, 0] },
  });
});
