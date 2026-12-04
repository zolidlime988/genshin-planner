import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApiInventoryItem } from "../shared/api";
import { formatCompactAmount, parseAmountInput } from "./amount-format";
import { InventoryAmounts } from "./InventoryInput";

afterEach(cleanup);

const baseSource = {
  provider: "lunaris",
  channel: "stable" as const,
  version: "7.0.0",
  sourceUrl: "https://api.lunaris.moe",
  fetchedAt: null,
  etag: null,
  lastModified: null,
  verification: "verified",
  placeholder: false,
};

describe("InventoryInput", () => {
  it("parses formatted commas and k/m shorthand accurately", () => {
    expect(parseAmountInput("18,000,000")).toBe(18_000_000);
    expect(parseAmountInput("18m")).toBe(18_000_000);
    expect(parseAmountInput("8.5M")).toBe(8_500_000);
    expect(parseAmountInput("250k")).toBe(250_000);
    expect(formatCompactAmount(18_000_000)).toBe("18M");
    expect(formatCompactAmount(8_242_475)).toBe("8.24M");
    expect(formatCompactAmount(420)).toBeNull();
  });

  it("formats Mora with thousand separators, shows compact badge, and accepts shorthand on Enter", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => true);
    const mora: ApiInventoryItem = {
      materialId: "mora",
      name: "Mora",
      kind: "currency",
      imageUrl: null,
      owned: [18_000_000],
      needed: [3_000_000],
      source: baseSource,
    };

    render(<InventoryAmounts item={mora} onSave={onSave} />);
    const input = screen.getByLabelText("Mora owned");
    expect(input).toHaveValue("18,000,000");
    expect(screen.getByText("18M")).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, "12.5m{Enter}");
    expect(onSave).toHaveBeenCalledWith([12_500_000]);
    expect(input).toHaveValue("12,500,000");
  });

  it("provides -/+ stepper buttons for countable single-tier materials", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => true);
    const crown: ApiInventoryItem = {
      materialId: "crown",
      name: "Crown of Insight",
      kind: "crown",
      imageUrl: null,
      owned: [5],
      needed: [3],
      source: baseSource,
    };

    render(<InventoryAmounts item={crown} onSave={onSave} />);
    const input = screen.getByLabelText("Crown of Insight owned");
    await user.click(screen.getByText("Owned"));
    expect(input).toHaveFocus();
    expect(input).toHaveValue("5");

    await user.click(screen.getByRole("button", { name: "Increase Crown of Insight owned" }));
    expect(input).toHaveValue("6");

    await user.click(screen.getByRole("button", { name: "Decrease Crown of Insight owned" }));
    expect(input).toHaveValue("5");
  });
});
