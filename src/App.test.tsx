import { renderRoute as render } from "./test/render-route";
import { rateSets } from "./domain/rate-sets";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App, type Api, type DashboardViewModel } from "./App";
import { LoginPage } from "./AccountPanel";
import type { ApiQueueItem, CatalogResponse } from "./shared/api";

const source = { provider: "lunaris", channel: "stable" as const, version: "7.0.0", sourceUrl: "https://api.lunaris.moe", fetchedAt: "2026-08-13T00:00:00Z", etag: "fixture", lastModified: null, verification: "verified", placeholder: false };
const shenhe: ApiQueueItem = {
  status: "queued", ready: false, completedAt: null,
  id: "shenhe", characterId: "10000063", name: "Shenhe", imageUrl: "https://api.lunaris.moe/data/assets/avataricon/UI_AvatarIcon_Shenhe.webp", releaseState: "released", version: "7.0.0", releaseVersion: "2.4", source, changeMarker: null, priority: "Must", orderIndex: 0, roleLabel: "Cryo support",
  current: { level: 80, ascension: 6, talents: [8, 8, 8] }, target: { level: 90, ascension: 6, talents: [9, 9, 9] },
  weapon: { instanceId: "weapon-1", weaponId: "13507", name: "Calamity Queller", imageUrl: "https://api.lunaris.moe/data/assets/weaponicon/UI_EquipIcon_Pole_Santika.webp", rarity: 5, refinement: 1, currentLevel: 80, currentAscension: 6, targetLevel: 90, targetAscension: 6 },
  estimate: { expectedResin: 2180, bestResin: 1640, conservativeResin: 4750, blockers: [], canStartDate: "2026-08-13", completionDate: "2026-10-12", allocationMissing: { mora: [1_900_000] } },
};
const zhongli: ApiQueueItem = { ...shenhe, id: "zhongli", characterId: "10000030", name: "Zhongli", imageUrl: "https://api.lunaris.moe/data/assets/avataricon/UI_AvatarIcon_Zhongli.webp", releaseVersion: "1.1", priority: "Next", orderIndex: 1, roleLabel: "Shield", current: { level: 20, ascension: 1, talents: [1, 1, 1] }, target: { level: 90, ascension: 6, talents: [8, 8, 8] }, weapon: null, estimate: { expectedResin: 3020, bestResin: 2500, conservativeResin: 3800, blockers: ["Obtain Cor Lapis outside resin farming"], canStartDate: "2026-10-12", completionDate: "2026-12-14", allocationMissing: { mora: [2_000_000] } } };
const dashboard: DashboardViewModel = {
  weekly: { start: "2026-11-30", reset: "2026-12-07", discountsLeft: 3, discountedCost: 30, standardCost: 60, bosses: [] },
  inactivePlans: [], revision: 1, today: { day: "2026-12-03", spent: 0, budget: 180, resinEmpty: false, tasks: [] },
  user: { id: "demo", displayName: "Demo", provider: "DEV", role: "admin" },
  settings: { worldLevel: 8, adventureRank: 60, serverRegion: "Asia", serverTimeZone: "Asia/Bangkok", displayTimeZone: "Asia/Bangkok", resinPerDay: 180, resinCap: 200, weeklyDiscountedClaims: 3, remainingDiscountedClaims: 3, enkaUid: null },
  queueMode: "automatic", queue: [shenhe, zhongli], inventory: { mora: [100_000] },
  inventoryItems: [{ materialId: "mora", name: "Mora", kind: "currency", imageUrl: "https://enka.network/ui/UI_ItemIcon_202.png", owned: [100_000], needed: [3_900_000], source }],
  estimates: { expectedResin: 5200, blockers: zhongli.estimate.blockers, schedule: [{ id: "shenhe", completionDate: "2026-10-12", resin: 2180 }, { id: "zhongli", completionDate: "2026-12-14", resin: 3020 }] },
  dataStatus: { providers: [{ provider: "lunaris", activeSnapshotId: "stable", lastSuccessAt: "2026-08-13T00:00:00Z", lastError: null }] },
  capturedRates: [{ version: "v1", source: "Data Gathering Discord supplied capture", capturedAt: "2026-08-13T00:00:00Z", immutable: true, rows: [{ family: "domainMastery", key: "45", payload: JSON.stringify({ difficulty: 45, sampleRuns: 2952, resinCost: 20, grades: [{ grade: 1, mean: 2.21, min: 2, max: 3 }] }) }, { family: "eliteBoss", key: "8", payload: JSON.stringify({ worldLevel: 8, sampleRuns: 11476, resinCost: 40, gemEquivalentMean: 8.64, bossMaterial: { mean: 2.55, min: 2, max: 3 } }) }] }],
};

const sent: Array<{ method: string; path: string; body?: unknown }> = [];
const client: Api = {
  getBootstrap: async () => dashboard,
  get: async <T,>(path: string) => (path.includes("weapons") ? [{ id: "13507", name: "Calamity Queller", rarity: 5, weaponType: "Polearm", assetUrl: null, source }] : [{ id: "10000031", name: "Fischl", releaseState: "released", version: "7.0.0", assetUrl: "fischl.webp", source }]) as T,
  send: async <T,>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown) => { sent.push({ method, path, ...(body === undefined ? {} : { body }) }); return {} as T; },
};
afterEach(() => { cleanup(); sent.length = 0; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function rosterClient(plans: ApiQueueItem[]): Api {
  return { ...client, get: async <T,>() => plans.map((plan) => ({ ...plan, assetUrl: plan.imageUrl })) as T };
}

async function chooseDropdown(
  user: ReturnType<typeof userEvent.setup>,
  triggerOrName: string | HTMLElement,
  valueOrLabel: string,
) {
  const trigger = typeof triggerOrName === "string"
    ? screen.getByRole("combobox", { name: triggerOrName })
    : triggerOrName;
  await user.click(trigger);
  const listboxId = trigger.getAttribute("aria-controls");
  const listbox = listboxId ? document.getElementById(listboxId) : screen.getByRole("listbox");
  if (!listbox) {
    throw new Error("Dropdown listbox did not open.");
  }
  const options = within(listbox).getAllByRole("option");
  const match = options.find((option) => option.getAttribute("data-value") === valueOrLabel)
    ?? options.find((option) => option.textContent?.includes(valueOrLabel));
  if (!match) {
    throw new Error(`Could not find option "${valueOrLabel}" in dropdown.`);
  }
  await user.click(match);
}

describe("page history", () => {
  it("opens the Dashboard review once from LINE and never completes on navigation", async () => {
    const { router } = render(<App client={client} />, "/?review=plan");
    const dialog = await screen.findByRole("dialog", { name: "Mark plan as done" });
    expect(within(dialog).getByRole("button", { name: "Confirm done" })).toBeDisabled();
    expect(router.state.location.search).toBe("");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => { await router.navigate("/planner"); await router.navigate(-1); });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent).toHaveLength(0);
  });
  it("follows Dashboard shortcuts and Planner statuses without duplicate entries or dialog steps", async () => {
    const { router } = render(<App initialData={dashboard} client={client} />);
    fireEvent.click(screen.getByRole("button", { name: /^Done/ }));
    expect(router.state.location.pathname).toBe("/planner/done");
    const wishlist = screen.getByRole("button", { name: /^Wishlist/ });
    fireEvent.click(wishlist);
    fireEvent.click(wishlist);
    fireEvent.click(screen.getByRole("button", { name: "Add character" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    await act(() => router.navigate(-1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: /^Done/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("link", { name: "Planner" })).toHaveAttribute("aria-current", "page");
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/");
    await act(() => router.navigate(2));
    expect(router.state.location.pathname).toBe("/planner/wishlist");
  });

  it("restores the originating catalog even after leaving the guide for Planner", async () => {
    const guideClient: Api = { ...client, get: (path) =>
      path.endsWith("/material-guide") ? Promise.reject(new Error("offline")) : client.get(path) };
    const { router } = render(<App initialData={dashboard} client={guideClient} />, "/characters");
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "Fisch" } });
    screen.getByRole("region", { name: "Characters page" }).scrollTop = 350;
    fireEvent.click(screen.getByRole("link", { name: "View Fischl material guide" }));
    expect(router.state.location.pathname).toBe("/characters/10000031");
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    await act(() => router.navigate(-1));
    expect(await screen.findByRole("heading", { name: "Fischl" })).toHaveFocus();
    await act(() => router.navigate(-1));
    expect(screen.getByRole("searchbox")).toHaveValue("Fisch");
    expect(screen.getByRole("region", { name: "Characters page" }).scrollTop).toBe(350);
    expect(screen.getByRole("link", { name: "View Fischl material guide" })).toHaveFocus();
    await act(() => router.navigate(1));
    expect(screen.getByRole("region", { name: "Characters page" }).scrollTop).toBe(0);
    expect(sent).toEqual([]);
  });

  it.each(["/planner/unknown", "/missing"])("offers recovery for %s", (path) => {
    render(<App initialData={dashboard} client={client} />, path);
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: "Go to Dashboard" }));
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
  });

  it("distinguishes an unknown character from a catalog still loading", async () => {
    render(<App initialData={dashboard} client={client} />, "/characters/missing");
    expect(screen.getByLabelText("Loading character")).toBeVisible();
    expect(await screen.findByRole("heading", { name: "Character not found" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Back to characters" })).toHaveAttribute("href", "/characters");
  });
});

describe("Weekly Bosses", () => {
  const drops = [
    { materialId: "113095", name: "Effulgent Illusion's Crown", imageUrl: null },
    { materialId: "113096", name: "Essence", imageUrl: null },
  ];
  const boss = { sourceId: "matrix", name: "Matrix", artwork: null, drops };
  const other = { sourceId: "Signora", name: "Signora", artwork: null, drops: [
    { materialId: "weekly-shogun", name: "Molten Moment", imageUrl: null },
    { materialId: "113025", name: "Molten Moment", imageUrl: "/api/assets/item/UI_ItemIcon_113025" },
  ] };
  const initial = {
    ...dashboard, weekly: { ...dashboard.weekly, bosses: [boss, other] },
    inventory: { "113095": [1], "113096": [1] },
    queue: [shenhe, zhongli].map((plan, i) => ({
      ...plan, estimate: { ...plan.estimate, allocationRequired: { [drops[i]!.materialId]: [6] },
        allocationMissing: { [drops[i]!.materialId]: [5] } },
    })),
    inventoryItems: drops.map((drop) => ({ ...drop, kind: "weekly-drop", owned: [1], needed: [5], source })),
  };
  const claimed = {
    ...initial, revision: 2, weekly: { ...initial.weekly, discountsLeft: 2,
      bosses: [{ ...boss, claim: { id: "task", day: initial.today.day, resin: 30 } }, other] },
  };
  it("puts outstanding unclaimed bosses first in plans and lists all bosses by name", async () => {
    const covered = { ...boss, sourceId: "covered", name: "Andrius", drops: [{ ...drops[0]!, materialId: "wolf" }] };
    const state = { ...claimed, weekly: { ...claimed.weekly, bosses: [...claimed.weekly.bosses, covered] },
      queue: [{ ...shenhe, estimate: { ...shenhe.estimate, allocationRequired: { wolf: [1], "113095": [2] },
        allocationMissing: { wolf: [0], "113095": [2] } } },
      { ...zhongli, estimate: { ...zhongli.estimate, allocationMissing: { "113025": [2] } } }] };
    render(<App initialData={state} client={client} />, "/weekly-bosses");
    const bosses = () => screen.getAllByRole("article").map(card => card.getAttribute("aria-label"));
    expect(bosses()).toEqual(["Signora", "Andrius", "Matrix"]);
    await userEvent.click(screen.getByRole("button", { name: "All bosses" }));
    expect(bosses()).toEqual(["Andrius", "Matrix", "Signora"]);
  });
  it("saves a domain level for one boss and shows the new per-claim forecast", async () => {
    const rate = { kind: "trounce" as const, automatic: true, bossLevel: 90, mean: 2.1 };
    const state = { ...initial, weekly: { ...initial.weekly, bosses: [{ ...boss, rate }] } };
    const send = vi.fn().mockResolvedValue({ ...state, revision: 2, weekly: { ...state.weekly,
      bosses: [{ ...boss, rate: { ...rate, automatic: false, bossLevel: 80, mean: 1.55 } }] } });
    render(<App initialData={state} client={{ ...client, send }} />, "/weekly-bosses");
    expect(screen.getByText("2.1 drops / claim")).toBeVisible();
    fireEvent.click(screen.getByRole("combobox", { name: "Domain level · Matrix" }));
    fireEvent.click(screen.getByRole("option", { name: "Lv. 80" }));
    expect(await screen.findByText("1.55 drops / claim")).toBeVisible();
    expect(send).toHaveBeenCalledWith("PATCH", "/api/settings", {
      weeklyDomainLevel: { sourceId: "matrix", level: 80, revision: 1 },
    });
  });

  it("previews pooled totals from Planner after a claim and saves only changed amounts", async () => {
    const plan = claimed.queue[0]!;
    const weeklyConversions = [{ from: "113096", to: "113095", quantity: 3 }];
    const send = vi.fn().mockResolvedValue({ ...claimed, revision: 3, inventory: { "113095": [1], "113096": [3] },
      queue: [{ ...plan, estimate: { ...plan.estimate, weeklyConversions, allocationMissing: { "113095": [2] } } }] });
    render(<App initialData={{ ...claimed, queue: [plan] }} client={{ ...client, send }} />, "/planner");
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit inventory · Matrix" }));
    const dialog = within(screen.getByRole("dialog", { name: "Weekly boss inventory" }));
    const save = dialog.getByRole("button", { name: "Save inventory" });
    expect(save).toBeDisabled();
    const essence = dialog.getByLabelText("Essence owned");
    expect(essence).toHaveValue("1");
    fireEvent.change(essence, { target: { value: "-2" } });
    expect(save).toBeDisabled();
    fireEvent.change(essence, { target: { value: "3" } });
    expect(dialog.getByText("4 / 6")).toBeVisible();
    expect(dialog.getByText("1 direct · 3 to convert")).toBeVisible();
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(save);
    expect(send).toHaveBeenCalledWith("PUT", "/api/weekly-bosses/inventory", {
      revision: 2, sourceId: "matrix", items: [{ materialId: "113096", quantity: 3 }],
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("1 direct · 3 to convert")).toBeVisible();
    expect(screen.getByText("2 left")).toBeVisible();
    expect(screen.getByText("Claimed this week")).toBeVisible();
  });

  it("opens all sibling drops even with no saved stock and keeps Cancel separate from claiming", () => {
    const send = vi.fn();
    render(<App initialData={{ ...initial, inventory: { "113095": [1] }, inventoryItems: [initial.inventoryItems[0]!] }}
      client={{ ...client, send }} />, "/inventory");
    fireEvent.click(screen.getByRole("button", { name: "Edit all drops · Matrix" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByLabelText("Essence owned")).toHaveValue("0");
    fireEvent.click(dialog.getByRole("button", { name: "Decrease Effulgent Illusion's Crown owned" }));
    expect(dialog.getByRole("button", { name: "Save inventory" })).toBeEnabled();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(send).not.toHaveBeenCalled();
  });

  it("shows the exact weekly conversion inputs before confirming an upgrade", async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockResolvedValue({ canApply: true, materials: [{
      materialId: "113095", required: [2], available: [1], spend: [1], missing: [0], crafted: [0],
      weeklyConversions: [{ from: "113096", to: "113095", quantity: 1 }],
    }] });
    render(<App initialData={{ ...initial, queue: [initial.queue[0]!] }} client={{ ...client, send }} />, "/planner");
    await user.click(screen.getByRole("button", { name: "Use Materials" }));
    const dialog = within(screen.getByRole("dialog", { name: "Use Materials" }));
    await chooseDropdown(user, "Skill", "9");
    expect(await dialog.findByText("Convert with Dream Solvent ×1")).toBeVisible();
    expect(dialog.getByText("Essence ×1 → Effulgent Illusion's Crown ×1")).toBeVisible();
    expect(dialog.getAllByRole("cell").map(cell => cell.textContent)).toEqual(["2", "2"]);
    expect(dialog.getByRole("button", { name: "Confirm upgrade" })).toBeEnabled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("explains the Dream Solvent assumption while weekly talent drops are missing", () => {
    render(<App initialData={claimed} client={client} />, "/planner");
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    const summary = within(screen.getByLabelText("Resin estimate for Shenhe"));
    fireEvent.click(summary.getByRole("button", { name: "How weekly boss drops are estimated" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/same weekly boss.+enough Dream Solvent/);
    expect(screen.getByText("5 left")).toBeVisible();
  });

  it("opens one shared card from Planner and keeps the allocated amounts unchanged through Claim and Undo", async () => {
    const send = vi.fn().mockResolvedValueOnce(claimed).mockResolvedValueOnce({ ...initial, revision: 3 });
    const { router } = render(<App initialData={initial} client={{ ...client, send }} />, "/planner");
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    fireEvent.click(screen.getByRole("link", { name: "View weekly boss" }));
    expect(router.state.location.pathname).toBe("/weekly-bosses");
    const card = screen.getByRole("article", { name: "Matrix" });
    expect(card).toHaveFocus();
    expect(within(card).getAllByRole("progressbar")).toHaveLength(2);
    expect(screen.queryByRole("article", { name: "Signora" })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Mark task done · Matrix" }));
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Mark done only" }));
    expect(await screen.findByText("2 of 3 discounts left")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).toBeNull());
    expect(send).toHaveBeenCalledWith("PUT", "/api/weekly-bosses", {
      day: initial.today.day, revision: 1, checked: true, sourceId: "matrix",
    });
    expect(within(card).getByText("Claimed this week")).toBeVisible();
    expect(within(card).getByText("Next · Dec 7")).toBeVisible();
    expect(within(card).getAllByText("5 left")).toHaveLength(2);
    for (const bar of within(card).getAllByRole("progressbar")) {
      expect(bar).toHaveAttribute("value", "1");
      expect(bar).toHaveAttribute("max", "6");
    }
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    fireEvent.click(screen.getByRole("link", { name: /Claimed this week.*Mon, Dec 7/ }));
    fireEvent.click(screen.getByRole("button", { name: "Undo · Matrix" }));
    expect(await screen.findByText("3 of 3 discounts left")).toBeVisible();
    expect(send).toHaveBeenLastCalledWith("PUT", "/api/weekly-bosses", {
      day: initial.today.day, revision: 2, checked: false, sourceId: "matrix",
    });
    expect(screen.getByRole("button", { name: "Mark task done · Matrix" })).toBeEnabled();
  });

  it("previews and records only entered quantities and shows exactly what Undo will remove", async () => {
    const received = [{ materialId: "113095", quantity: 2 }, { materialId: "113096", quantity: 1 }];
    const send = vi.fn().mockResolvedValueOnce({ ...claimed, inventory: { "113095": [3], "113096": [2] },
      weekly: { ...claimed.weekly, bosses: [{ ...boss, claim: { id: "task", day: initial.today.day, resin: 30, drops: received } }, other] } });
    render(<App initialData={initial} client={{ ...client, send }} />, "/weekly-bosses");
    fireEvent.click(screen.getByRole("button", { name: "Mark task done · Matrix" }));
    const dialog = within(screen.getByRole("dialog", { name: "Record weekly drops" }));
    const input = dialog.getByLabelText("Effulgent Illusion's Crown received");
    expect(input).toHaveValue("0");
    fireEvent.change(input, { target: { value: "1.5" } });
    expect(dialog.getByRole("alert")).toHaveTextContent("whole number");
    expect(dialog.getByRole("button", { name: "Mark done only" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "2" } });
    expect(dialog.getByText("3")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "Increase Essence received" }));
    expect(dialog.getByLabelText("Essence received")).toHaveValue("1");
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Add to Inventory" }));
    expect(send).toHaveBeenCalledWith("PUT", "/api/weekly-bosses", {
      day: initial.today.day, revision: 1, sourceId: "matrix", checked: true, drops: received,
    });
    const receipt = within(await screen.findByRole("group", { name: "Added to Inventory" }));
    expect(receipt.getByRole("button", { name: "Effulgent Illusion's Crown × 2" })).toBeVisible();
    expect(receipt.getByRole("button", { name: "Essence × 1" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add drops · Matrix" })).toBeNull();
  });

  it("lets the player add missing drops once, even on an earlier claim with no Resin left", async () => {
    const send = vi.fn().mockResolvedValue(claimed);
    render(<App initialData={{ ...claimed, today: { ...claimed.today, resinEmpty: true } }} client={{ ...client, send }} />, "/weekly-bosses");
    fireEvent.click(screen.getByRole("button", { name: "Add drops · Matrix" }));
    expect(screen.getByText(/No extra Resin/)).toBeVisible();
    const save = screen.getByRole("button", { name: "Add to Inventory" });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Increase Essence received" }));
    fireEvent.click(save);
    expect(send).toHaveBeenCalledWith("PUT", "/api/weekly-bosses", {
      day: initial.today.day, revision: 2, sourceId: "matrix", checked: true, drops: [{ materialId: "113096", quantity: 1 }],
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).toBeNull());
  });

  it("opens the same flow from Dashboard, leaves canceled runs unchecked and sends the daily task ID", async () => {
    const task = { planId: shenhe.id, id: "task", sourceId: "matrix", materialId: "113095", materialName: "Crown",
      kind: "weeklyBoss" as const, imageUrl: null, day: initial.today.day, checked: false, resin: 30, discounts: 1, runs: 1 };
    const received = [{ materialId: "113096", quantity: 1 }];
    const start = { ...initial, today: { ...initial.today, tasks: [task] } };
    const send = vi.fn().mockResolvedValueOnce({ ...claimed, today: { ...initial.today, spent: 30,
      tasks: [{ ...task, checked: true, drops: received }] } }).mockResolvedValueOnce({ ...start, revision: 3 });
    render(<App initialData={start} client={{ ...client, send }} />);
    const checkbox = () => screen.getByRole("checkbox", { name: /Done today · Shenhe/ });
    fireEvent.click(checkbox());
    fireEvent.click(screen.getByRole("button", { name: "Increase Essence received" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).toBeNull());
    expect(checkbox()).not.toBeChecked();
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(checkbox());
    expect(screen.getByLabelText("Essence received")).toHaveValue("0");
    fireEvent.click(screen.getByRole("button", { name: "Increase Essence received" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to Inventory" }));
    expect(send).toHaveBeenCalledWith("PUT", "/api/daily-tasks", {
      day: task.day, revision: 1, id: task.id, checked: true, drops: received,
    });
    await waitFor(() => expect(checkbox()).toBeChecked());
    fireEvent.click(checkbox());
    expect(send).toHaveBeenLastCalledWith("PUT", "/api/daily-tasks", {
      day: task.day, revision: 2, id: task.id, checked: false,
    });
    await waitFor(() => expect(checkbox()).not.toBeChecked());
  });

  it("keeps Undo available when Resin is empty and lists a synced reward only once in All bosses", () => {
    render(<App initialData={{ ...claimed, queue: [], today: { ...claimed.today, resinEmpty: true } }} client={client} />, "/weekly-bosses");
    fireEvent.click(screen.getByRole("button", { name: "Show all bosses" }));
    expect(screen.getByRole("button", { name: "All bosses" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Undo · Matrix" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Mark task done · Signora" })).toBeDisabled();
    expect(screen.getByText("Molten Moment").querySelector("img")).toHaveAttribute("src", "/api/assets/item/UI_ItemIcon_113025");
    fireEvent.click(screen.getByRole("button", { name: "Edit inventory · Signora" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getAllByRole("textbox")).toHaveLength(1);
    expect(dialog.getByLabelText("Molten Moment owned")).toHaveValue("0");
  });
});

describe("Resin Runway UI", () => {
  it("presents the app name as the sign-in heading without a workspace link", async () => {
    render(<LoginPage client={{ ...client, get: async <T,>() => ({ line: true, local: false }) as T }} />);
    const heading = screen.getByRole("heading", { name: "Resin Runway", level: 1 });
    expect(heading).toHaveTextContent("Resin Runway");
    expect(screen.queryByRole("link", { name: "Resin Runway home" })).not.toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Continue with LINE" })).toHaveAttribute("href", expect.stringMatching(/^\/api\/auth\/login/));
  });

  it("keeps the brand static and offers a retry when the planner cannot load", async () => {
    render(<App client={{ ...client, getBootstrap: async () => { throw new Error("Service unavailable"); } }} />);
    expect(await screen.findByRole("heading", { name: "Planner unavailable" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable");
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.queryByRole("link", { name: "Resin Runway home" })).not.toBeInTheDocument();
  });

  it("renders the reference dashboard anatomy from typed API data", () => {
    render(<App initialData={dashboard} client={client} />);
    expect(screen.getByRole("main", { name: "Resin Runway" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Today’s farming" })).toBeInTheDocument();
    expect(screen.getByText("Plan overview")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark plan as done" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Edit plan" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    expect(screen.getByRole("img", { name: "1,640–4,750 Resin based on drop rates" })).toBeInTheDocument();
    expect(screen.getByText("Calamity Queller")).toBeInTheDocument();
  });

  it("moves the menu state and changes the destination through a page transition", async () => {
    const user = userEvent.setup();
    const startViewTransition = vi.fn((update: () => void) => {
      update();
      return { finished: Promise.resolve() };
    });
    const originalTransition = Object.getOwnPropertyDescriptor(document, "startViewTransition");
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: startViewTransition });

    try {
      render(<App initialData={dashboard} client={client} />);
      const primary = screen.getByRole("navigation", { name: "Primary navigation" });
      const dashboardButton = within(primary).getByRole("link", { name: "Dashboard" });
      const domainsButton = within(primary).getByRole("link", { name: "Domains" });

      expect(dashboardButton).toHaveAttribute("aria-current", "page");
      expect(domainsButton).not.toHaveAttribute("aria-current");

      await user.click(domainsButton);

      expect(startViewTransition).toHaveBeenCalledTimes(1);
      expect(domainsButton).toHaveAttribute("aria-current", "page");
      expect(dashboardButton).not.toHaveAttribute("aria-current");
      expect(screen.getByRole("heading", { name: "Domain drop rates" })).toBeInTheDocument();
    } finally {
      if (originalTransition) Object.defineProperty(document, "startViewTransition", originalTransition);
      else Reflect.deleteProperty(document, "startViewTransition");
    }
  });

  it("preserves navigation labels and the active destination in the collapsed workspace", async () => {
    const user = userEvent.setup();
    render(<App initialData={{ ...dashboard, user: { ...dashboard.user, role: "user" } }} client={client} />);
    await user.click(screen.getByRole("button", { name: "Collapse navigation" }));
    expect(screen.getByRole("button", { name: "Expand navigation" })).toHaveAttribute("aria-expanded", "false");
    const planner = screen.getByRole("link", { name: "Planner" });
    expect(planner).toHaveAttribute("title", "Planner");
    await user.click(planner);
    expect(planner).toHaveAttribute("aria-current", "page");
    await user.click(screen.getByRole("link", { name: "Account settings" }));
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
    const home = screen.getByRole("link", { name: "Resin Runway home" });
    expect(home).toHaveAttribute("href", "/");
    await user.click(home);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Expand navigation" })).toHaveAttribute("aria-expanded", "false");
    expect(sent).toHaveLength(0);
  });

  it("skips document transitions when the user prefers reduced motion", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const original = Object.getOwnPropertyDescriptor(document, "startViewTransition");
    const transition = vi.fn();
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: transition });
    try {
      render(<App initialData={dashboard} client={client} />);
      await user.click(screen.getByRole("link", { name: "Inventory" }));
      expect(screen.getByRole("region", { name: "Inventory page" })).toBeVisible();
      expect(transition).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(document, "startViewTransition", original);
      else Reflect.deleteProperty(document, "startViewTransition");
    }
  });

  it("shows extra Dashboard blockers in place and leaves the queue untouched", async () => {
    const user = userEvent.setup();
    const blockers = ["Waiting for an item", "A second material is unavailable", "A third material is unavailable"];
    const plan = { ...shenhe, estimate: { ...shenhe.estimate, blockers } };
    const { router } = render(<App initialData={{ ...dashboard, queue: [plan] }} client={client} />);
    const toggle = screen.getByRole("button", { name: "Show 2 more blockers for Shenhe" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("A third material is unavailable")).toBeVisible();
    await user.click(toggle);
    expect(screen.queryByText("A third material is unavailable")).toBeNull();
    expect(router.state.location.pathname).toBe("/");
    expect(sent).toHaveLength(0);
  });

  it("keeps plan counts available without the chart and navigates from the legend", async () => {
    const user = userEvent.setup();
    const { router } = render(<App initialData={{ ...dashboard, inactivePlans: [{ ...zhongli, status: "wishlist" }], queue: [shenhe] }} client={client} />);
    const wishlist = screen.getByRole("button", { name: "Wishlist 1" });
    expect(screen.getByRole("button", { name: "Queued 1" })).toBeVisible();
    await user.hover(wishlist);
    expect(document.querySelector(".plan-chart")).toHaveTextContent("1Wishlist");
    await user.unhover(wishlist);
    expect(document.querySelector(".plan-chart")).toHaveTextContent("2Plans");
    await user.click(wishlist);
    expect(router.state.location.pathname).toBe("/planner/wishlist");
    expect(screen.getByRole("article", { name: "Zhongli plan" })).toBeVisible();
  });

  it("requires confirmation before removing a plan and restores focus on cancel", async () => {
    const user = userEvent.setup();
    const after = { ...dashboard, queue: [zhongli] };
    const remove = vi.fn().mockResolvedValue(after);
    render(<App initialData={dashboard} client={{ ...client, send: remove }} />, "/planner");
    const trigger = screen.getByRole("button", { name: "Remove plan for Shenhe" });
    await user.click(trigger);
    expect(screen.getByRole("dialog", { name: "Remove Shenhe’s plan?" })).toHaveTextContent("shared inventory stays the same");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(trigger).toHaveFocus();
    expect(remove).not.toHaveBeenCalled();
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Remove plan" }));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("DELETE", "/api/character-plans/shenhe");
    expect(screen.queryByRole("article", { name: "Shenhe plan" })).toBeNull();
    expect(screen.getByRole("region", { name: "Planner page" })).toHaveFocus();
    expect(await screen.findByText("Plan removed.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Dismiss notice" }));
    expect(screen.queryByText("Plan removed.")).toBeNull();
  });

  it("announces a failed removal and keeps the saved plan visible", async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockRejectedValue(new Error("Could not remove the plan."));
    render(<App initialData={dashboard} client={{ ...client, send }} />, "/planner");
    await user.click(screen.getByRole("button", { name: "Remove plan for Shenhe" }));
    await user.click(screen.getByRole("button", { name: "Remove plan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not remove the plan.");
    expect(screen.getByRole("article", { name: "Shenhe plan" })).toBeVisible();
  });

  it("shows Resin-budget days in the estimate card even when checklist work blocks completion", () => {
    const blockedPlan: ApiQueueItem = {
      ...shenhe,
      estimate: {
        ...shenhe.estimate,
        expectedResin: 1_580,
        blockers: ["Obtain 96 chimeric-core outside resin farming"],
      },
    };
    render(<App initialData={{ ...dashboard, queue: [blockedPlan], estimates: { ...dashboard.estimates, expectedResin: 1_580 } }} client={client} />);

    const estimateCard = screen.getByText("Estimated Resin Needed").closest("section");
    expect(estimateCard).not.toBeNull();
    expect(within(estimateCard!).getByText("≈ 9 Resin-budget days at 180/day")).toBeInTheDocument();
    expect(screen.getByText("Forecast blocked by outstanding items")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    const summary = within(screen.getByLabelText("Resin estimate for Shenhe"));
    expect(summary.getByText("Budget days")).toBeVisible();
    expect(summary.getByText("≈ 9")).toBeVisible();
    expect(screen.queryByText(/Forecast ·/)).toBeNull();
  });

  it("shows the expected Resin within the observed range and explains budget days separately from the forecast", async () => {
    const user = userEvent.setup();
    const plan = { ...shenhe, estimate: { ...shenhe.estimate, expectedResin: 210, bestResin: 150, conservativeResin: 240 } };
    render(<App initialData={{ ...dashboard, queue: [plan] }} client={client} />, "/planner");
    await user.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    const summary = within(screen.getByLabelText("Resin estimate for Shenhe"));
    expect(summary.getByText("210")).toBeVisible();
    expect(summary.queryByRole("button", { name: "How weekly boss drops are estimated" })).toBeNull();
    expect(summary.getByText("≈ 2")).toBeVisible();
    expect(summary.getByText("at 180/day")).toBeVisible();
    const range = summary.getByRole("img", { name: "150–240 Resin based on drop rates" });
    expect(parseFloat(range.querySelector("i")!.style.left)).toBeCloseTo(66.67, 2);
    await user.click(summary.getByRole("button", { name: "How Resin budget days work" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/210 Resin divided by 180.+farming take longer/);
    await user.keyboard("{Escape}");
    await user.hover(summary.getByRole("button", { name: "How the Resin range works" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("The diamond marks the 210 Resin estimate.");
  });

  it.each([0, 120])("omits the range when all Resin scenarios cost %i", (amount) => {
    const plan = { ...shenhe, estimate: { ...shenhe.estimate, expectedResin: amount, bestResin: amount, conservativeResin: amount } };
    render(<App initialData={{ ...dashboard, queue: [plan] }} client={client} />, "/planner");
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    expect(screen.queryByText("Resin range")).toBeNull();
    expect(screen.getByText(amount ? "≈ 1" : "No Resin needed")).toBeVisible();
  });

  it.each([0, 1_580])("explains the missing source and shows only the verified estimate of %i Resin", (expectedResin) => {
    const book = { materialId: "104365", name: "Teachings of Glory", kind: "talent-book", imageUrl: null, owned: [], needed: [6], source };
    const plan: ApiQueueItem = {
      ...shenhe, name: "Danica",
      estimate: {
        ...shenhe.estimate, expectedResin, completionDate: "",
        blockers: ["Obtain 168 Flockingweed outside resin farming", "missing-canonical-source: material 104365"],
      },
    };
    render(<App initialData={{ ...dashboard, queue: [plan], inventoryItems: [book], estimates: { ...dashboard.estimates, expectedResin } }} client={client} />);
    expect(screen.getByText("Some material costs are unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    const row = within(screen.getByRole("article", { name: "Danica plan" }));
    expect(row.getByText(/A farming source is not verified for Teachings of Glory/)).toBeInTheDocument();
    expect(row.getByText(expectedResin > 0 ? "1,580 Resin" : "Resin unknown")).toBeInTheDocument();
    expect(row.queryByText("Partial estimate") !== null).toBe(expectedResin > 0);
    expect(row.queryByText(/Forecast ·/)).not.toBeInTheDocument();
    const need = row.getByRole("button", { name: "Flockingweed, 168 needed" });
    expect(need).toHaveTextContent("Flockingweed×168");
    expect(row.queryByText(/Obtain 168/)).toBeNull();
    fireEvent.click(row.getByRole("button", { name: "Details for Danica" }));
    expect(need).toBeVisible();
    expect(row.getAllByText(/A farming source is not verified/)).toHaveLength(1);
    const summary = row.queryByLabelText("Resin estimate for Danica");
    if (expectedResin > 0) {
      expect(summary).toHaveTextContent("Partial Resin estimate");
      expect(summary).toHaveTextContent("1,580");
    } else {
      expect(summary).toBeNull();
      expect(row.queryByText("No Resin needed")).toBeNull();
    }
  });

  it("includes the boss-type estimate while the individual boss schedule is pending", () => {
    const drop = { materialId: "113097", name: "Damaged Flint", kind: "boss-drop", imageUrl: null, owned: [], needed: [46], source };
    const plan: ApiQueueItem = {
      ...shenhe, name: "Danica",
      estimate: { ...shenhe.estimate, expectedResin: 4_580, completionDate: "", blockers: ["boss-schedule-pending: eliteBoss 113097"] },
    };
    render(<App initialData={{ ...dashboard, queue: [plan], inventoryItems: [drop], estimates: { ...dashboard.estimates, expectedResin: 4_580 } }} client={client} />);
    expect(screen.getByText("Includes estimates based on boss material types.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    const row = within(screen.getByRole("article", { name: "Danica plan" }));
    expect(row.getByText("4,580 Resin")).toBeInTheDocument();
    const boss = row.getByRole("button", { name: "Boss pending for Damaged Flint" });
    expect(boss).toHaveTextContent("Boss pending");
    expect(row.queryByText(/Resin estimate uses/)).toBeNull();
    fireEvent.click(boss);
    expect(boss).toHaveAccessibleDescription(/Damaged Flint.+Resin estimate uses Boss Material rates/);
    fireEvent.click(boss);
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(row.queryByText(/Forecast ·/)).not.toBeInTheDocument();
  });

  it("shows the same per-plan shortages and pending boss details on Dashboard and Planner", async () => {
    const user = userEvent.setup();
    const core = {
      materialId: "112149", name: "Chimeric Core", kind: "enemy-drop", owned: [0], needed: [90],
      imageUrl: "https://enka.network/ui/UI_ItemIcon_112149.png", source,
    };
    const weed = { ...core, materialId: "fairy-wormwood", name: "Fairy Wormwood", imageUrl: null };
    const boss = { ...core, materialId: "113095", name: "Material #113095", kind: "weekly-drop", imageUrl: null };
    const plan = {
      ...shenhe, name: "Anastasya",
      estimate: {
        ...shenhe.estimate, completionDate: "",
        blockers: [
          "Obtain 33 112149 outside resin farming",
          "boss-schedule-pending: weeklyBoss 113095",
          "Obtain 61 fairy-wormwood outside resin farming",
        ],
        allocationMissing: { "112149": [1, 0, 32], "113095": [12], "fairy-wormwood": [61] },
      },
    };
    render(<App client={client} initialData={{ ...dashboard, queue: [plan], inventoryItems: [core, weed, boss] }} />);

    for (const page of ["Dashboard", "Planner"]) {
      if (page === "Planner") await user.click(screen.getByRole("button", { name: "Review in Planner" }));
      const summary = within(screen.getByRole("group", { name: "Blockers for Anastasya" }));
      expect(summary.getByText("Outside Resin")).toBeVisible();
      expect(summary.getAllByRole("listitem")).toHaveLength(2);
      expect(summary.queryByText(/Obtain|Resin estimate uses|more$/)).toBeNull();
      const shortage = summary.getByRole("button", { name: "Chimeric Core, 33 needed" });
      const icon = shortage.querySelector("img")!;
      expect(icon).toHaveAttribute("src", "/api/assets/item/UI_ItemIcon_112149");
      fireEvent.error(icon);
      expect(shortage.querySelector("img")).toBeNull();
      expect(within(shortage).getByText("Chimeric Core")).toBeVisible();
      expect(summary.getByRole("button", { name: "Fairy Wormwood, 61 needed" })).toHaveTextContent("Fairy Wormwood×61");
      await user.hover(shortage);
      expect(shortage).toHaveAccessibleDescription(/Chimeric Core.+Grade 3 ×32 · Grade 1 ×1/);
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("tooltip")).toBeNull();
      const pending = summary.getByRole("button", { name: "Weekly boss pending for Material #113095" });
      await user.click(pending);
      expect(pending).toHaveAccessibleDescription(/Material #113095 ×12.+standard weekly boss claim costs/);
      await user.keyboard("{Escape}");
      expect(screen.queryByText(/Forecast ·/)).toBeNull();
    }
    await user.click(screen.getByRole("button", { name: "Mark Anastasya as done" }));
    const review = within(screen.getByRole("dialog"));
    expect(review.getByText("Outside Resin · Chimeric Core ×33, Fairy Wormwood ×61")).toBeVisible();
    expect(review.getByText(/Weekly boss pending · Material #113095/)).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  it("separates unavailable rates from pending bosses without implying a known cost", () => {
    const plan: ApiQueueItem = {
      ...shenhe,
      estimate: {
        ...shenhe.estimate, expectedResin: 0, completionDate: "",
        blockers: [
          "boss-schedule-pending: weeklyBoss storm-drop",
          "rates-not-configured: World Level 10 is inactive",
          "rates-not-configured: World Level 10 is inactive",
          "Obtain 1200 desert-flower outside resin farming",
        ],
      },
    };
    render(<App initialData={{ ...dashboard, queue: [plan] }} client={client} />, "/planner");
    const row = within(screen.getByRole("article", { name: "Shenhe plan" }));
    expect(row.getByText("Resin unknown")).toBeVisible();
    expect(row.getByText("Rates unavailable · World Level 10")).toBeVisible();
    expect(row.getByRole("button", { name: "desert flower, 1,200 needed" })).toHaveTextContent("desert flower×1,200");
    const pending = row.getByRole("button", { name: "Weekly boss pending for storm drop" });
    fireEvent.click(pending);
    expect(pending).toHaveAccessibleDescription(/Resin cost unavailable/);
    expect(row.queryByText(/Forecast ·|rates-not-configured|estimate uses|more$/)).toBeNull();
  });

  it("asks for a daily budget instead of inventing Resin days when the budget is zero", () => {
    render(<App initialData={{ ...dashboard, settings: { ...dashboard.settings, resinPerDay: 0 }, queue: [shenhe] }} client={client} />);

    const estimateCard = screen.getByText("Estimated Resin Needed").closest("section");
    expect(estimateCard).not.toBeNull();
    expect(within(estimateCard!).getByText("Set a daily Resin budget to estimate days")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));
    const summary = within(screen.getByLabelText("Resin estimate for Shenhe"));
    expect(summary.getByText("Not set")).toBeVisible();
    expect(summary.queryByText(/≈/)).toBeNull();
  });

  it("serves same-origin synced material images and keeps the category visible when artwork is unavailable", () => {
    const weeklyDrop = {
      materialId: "113075",
      name: "Ascended Sample: Queen",
      kind: "weekly-drop",
      imageUrl: "https://enka.network/ui/UI_ItemIcon_113075.png",
      owned: [0],
      needed: [12],
      source,
    };
    const xp = { ...weeklyDrop, materialId: "character-xp", name: "Character EXP points", kind: "experience", imageUrl: null, needed: [1000] };
    const cryoTraveler = {
      ...shenhe,
      id: "cryo-traveler",
      characterId: "10000005_CRYO",
      name: "Traveler · Cryo",
      estimate: { ...shenhe.estimate, allocationMissing: { "113075": [12], "character-xp": [1000] } },
    };
    render(<App initialData={{ ...dashboard, queue: [cryoTraveler], inventoryItems: [weeklyDrop, xp] }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    fireEvent.click(screen.getByRole("button", { name: "Details for Traveler · Cryo" }));

    const weeklyBossMaterials = screen.getByRole("region", { name: "Weekly Boss Material" });
    const card = within(weeklyBossMaterials).getByRole("listitem");
    expect(within(card).getByText("Ascended Sample: Queen")).toBeInTheDocument();
    const img = card.querySelector("img")!;
    expect(img).toHaveAttribute("src", "/api/assets/item/UI_ItemIcon_113075");
    fireEvent.error(img);
    expect(within(card).getByRole("img", { name: "Artwork unavailable" })).toBeInTheDocument();
    expect(within(weeklyBossMaterials).getByRole("heading", { name: "Weekly Boss Material" })).toBeInTheDocument();
    const experience = screen.getByRole("region", { name: "Character EXP" });
    expect(within(experience).getByRole("listitem").querySelector("img"))
      .toHaveAttribute("src", "/api/assets/item/UI_ItemIcon_104003");
  });

  it.each([
    { moraMissing: 0, covered: "5,397,530", status: "Done" },
    { moraMissing: 397_530, covered: "5,000,000", status: "In Progress" },
  ])("groups required materials by type with X/Y progress and status chips when $moraMissing Mora is missing", ({ moraMissing, covered, status }) => {
    const gem = { materialId: "104161", name: "Shivada Jade Sliver", kind: "gem", imageUrl: null, owned: [0, 9, 0, 0], needed: [1, 0, 9, 6], source };
    const boss = { ...gem, materialId: "113001", name: "Boss drop", kind: "boss-drop", owned: [], needed: [46] };
    const crown = { ...gem, materialId: "crown", name: "Crown of Insight", kind: "crown", owned: [3], needed: [0] };
    const plan = {
      ...shenhe,
      estimate: {
        ...shenhe.estimate,
        moraRequired: 5_397_530,
        allocationRequired: { mora: [5_397_530], [gem.materialId]: [1, 9, 9, 6], [boss.materialId]: [46], crown: [3] },
        allocationMissing: { mora: [moraMissing], [gem.materialId]: [1, 0, 9, 6], [boss.materialId]: [46], crown: [0] },
        allocationCrafted: { [gem.materialId]: [0, 4, 0, 0] },
      },
    };
    render(<App initialData={{ ...dashboard, queue: [plan], inventoryItems: [gem, boss, crown] }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    fireEvent.click(screen.getByRole("button", { name: "Details for Shenhe" }));

    const materials = screen.getByRole("region", { name: "Required materials" });
    const currency = within(materials).getByRole("region", { name: "Currency" });
    expect(within(currency).getByText("Mora")).toBeInTheDocument();
    expect(within(currency).getByText(status)).toBeInTheDocument();
    expect(currency.textContent).toContain(`${covered} / 5,397,530`);

    const gems = within(materials).getByRole("region", { name: "Ascension Gem" });
    expect(within(gems).getByText("Shivada Jade")).toBeInTheDocument();
    expect(within(gems).getByText("In Progress")).toBeInTheDocument();
    const craftTrigger = within(gems).getByRole("button", { name: "Includes 4 crafted 3:1" });
    fireEvent.mouseEnter(craftTrigger);
    expect(within(screen.getByRole("tooltip")).getByRole("row", { name: "Fragment +4 0" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    for (const [grade, progress] of [["Sliver", "0/1"], ["Fragment", "9/9"], ["Chunk", "0/9"], ["Gemstone", "0/6"]] as const) {
      expect(within(gems).getByText(grade).nextElementSibling).toHaveTextContent(progress);
    }

    const bosses = within(materials).getByRole("region", { name: "Boss Material" });
    expect(within(bosses).getByText("Not Started")).toBeInTheDocument();
    expect(bosses.textContent).toContain("0 / 46");

    // Fully covered materials remain visible with a Done status chip.
    const talentMaterial = within(materials).getByRole("region", { name: "Talent Material" });
    expect(within(talentMaterial).getByText("Crown of Insight")).toBeInTheDocument();
    expect(within(talentMaterial).getByText("Done")).toBeInTheDocument();
    expect(talentMaterial.textContent).toContain("3 / 3");
  });

  it("moves every queue item and persists manual order", async () => {
    const user = userEvent.setup(); render(<App initialData={dashboard} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    await user.click(screen.getByRole("button", { name: "Move Zhongli up" }));
    expect(sent).toContainEqual({ method: "PUT", path: "/api/queue", body: { mode: "manual", ids: ["zhongli", "shenhe"] } });
  });

  it("keeps a queue card visible when it moves across an infinite-scroll batch boundary", async () => {
    const user = userEvent.setup();
    const queue = Array.from({ length: 12 }, (_, index) => ({
      ...shenhe,
      id: `plan-${index + 1}`,
      characterId: `character-${index + 1}`,
      name: `Character ${index + 1}`,
      orderIndex: index,
    }));
    let currentData: DashboardViewModel = { ...dashboard, queue };
    const reorderClient: Api = {
      ...client,
      getBootstrap: async () => currentData,
      send: async <T,>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown) => {
        if (method === "PUT" && path === "/api/queue") {
          const ids = (body as { ids: string[] }).ids;
          const plans = new Map(currentData.queue.map((plan) => [plan.id, plan]));
          currentData = { ...currentData, queue: ids.map((id, index) => ({ ...plans.get(id)!, orderIndex: index })) };
        }
        return {} as T;
      },
    };
    render(<App initialData={currentData} client={reorderClient} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    await user.click(screen.getByRole("button", { name: "Load more build queue" }));
    await user.click(screen.getByRole("button", { name: "Move Character 11 up" }));

    expect(await screen.findByText("Showing 12 of 12")).toBeInTheDocument();
    const movedCard = screen.getByRole("heading", { name: "Character 11" }).closest("article");
    expect(movedCard).not.toBeNull();
    expect(within(movedCard!).getByText("10", { selector: ".rank" })).toBeInTheDocument();
  });

  it("loads the build queue incrementally via infinite scroll without losing global queue ranks", async () => {
    const user = userEvent.setup();
    const queue = Array.from({ length: 12 }, (_, index) => ({
      ...shenhe,
      id: `plan-${index + 1}`,
      characterId: `character-${index + 1}`,
      name: `Character ${index + 1}`,
      orderIndex: index,
    }));
    render(<App initialData={{ ...dashboard, queue }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    expect(screen.getByText("Showing 10 of 12")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Character 10" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Character 11" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more build queue" }));

    expect(screen.getByText("Showing 12 of 12")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Character 10" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Character 11" })).toBeInTheDocument();
    expect(screen.getByText("11", { selector: ".rank" })).toBeInTheDocument();
    expect(screen.getByText("All 12 items shown")).toBeInTheDocument();
  });

  it("uses the Planner page as the single vertical scroll area with a sticky toolbar", async () => {
    const queue = Array.from({ length: 12 }, (_, index) => ({
      ...shenhe,
      id: `plan-${index + 1}`,
      characterId: `character-${index + 1}`,
      name: `Character ${index + 1}`,
      orderIndex: index,
    }));
    render(<App initialData={{ ...dashboard, queue }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    const page = screen.getByRole("region", { name: "Planner page" });
    const results = within(page).getByRole("region", { name: "Build queue results" });
    expect(page).toHaveAttribute("tabindex", "0");
    expect(results).not.toHaveAttribute("tabindex");
    expect(screen.getByRole("button", { name: "Load more build queue" })).toBeInTheDocument();
  });

  it("searches the build queue by character, role, and weapon", async () => {
    const user = userEvent.setup();
    const wishlist = { ...shenhe, id: "albedo", characterId: "10000038", name: "Albedo", roleLabel: "Wishlist", priority: "Later" as const, weapon: null, orderIndex: 2 };
    render(<App initialData={{ ...dashboard, queue: [shenhe, zhongli, wishlist] }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    await user.type(screen.getByRole("searchbox", { name: "Search build queue" }), "shield");
    expect(screen.getByRole("heading", { name: "Zhongli" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Shenhe" })).not.toBeInTheDocument();
    expect(screen.getByText("Showing 1 of 1 result · 3 total")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear build queue search" }));
    await user.type(screen.getByRole("searchbox", { name: "Search build queue" }), "calamity");
    expect(screen.getByRole("heading", { name: "Shenhe" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Zhongli" })).not.toBeInTheDocument();
  });

  it("keeps focus inside Filters when clicking option labels and supports keyboard and focus dismissal", async () => {
    const user = userEvent.setup();
    render(<App initialData={dashboard} client={client} />, "/planner");
    const trigger = screen.getByRole("button", { name: "Filter build queue" });
    await user.click(trigger);
    const filters = screen.getByRole("group", { name: "Build queue filters" });
    const released = within(filters).getByRole("checkbox", { name: "Released" });
    const label = within(filters).getByText("Released");

    // Pressing a label focuses the closest focusable ancestor before forwarding the click.
    await user.pointer({ target: label, keys: "[MouseLeft>]" });
    expect(filters).toHaveFocus();
    await user.pointer({ target: label, keys: "[/MouseLeft]" });
    expect(released).toBeChecked();
    expect(released).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    await user.keyboard(" ");
    expect(released).not.toBeChecked();
    await user.click(label);
    await user.click(released);
    expect(released).not.toBeChecked();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger);
    await user.tab({ shift: true });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("filters plan collections by intent, role tag, release state, and planning state and dismisses on outside click", async () => {
    const user = userEvent.setup();
    const wishlist = { ...shenhe, id: "albedo", characterId: "10000038", name: "Albedo", roleLabel: "Wishlist", priority: "Later" as const, weapon: null, orderIndex: 2 };
    render(<App initialData={{ ...dashboard, queue: [shenhe, zhongli, wishlist] }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    const filterTrigger = screen.getByRole("button", { name: "Filter build queue" });
    await user.click(filterTrigger);
    expect(filterTrigger).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("checkbox", { name: "Wishlist" }));
    expect(screen.getByRole("heading", { name: "Albedo" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Shenhe" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Wishlist filter" })).toBeInTheDocument();

    // Clicking outside closes the filter popover automatically.
    await user.click(screen.getByRole("heading", { name: "Character plans" }));
    expect(filterTrigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "Build queue filters" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear all build queue filters" }));
    expect(screen.getByRole("heading", { name: "Shenhe" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Albedo" })).toBeInTheDocument();
  });

  it("sorts the planner view without changing global ranks or exposing queue moves", async () => {
    const user = userEvent.setup();
    const albedo = { ...shenhe, id: "albedo", characterId: "10000038", name: "Albedo", orderIndex: 0 };
    render(<App initialData={{ ...dashboard, queue: [{ ...shenhe, orderIndex: 1 }, albedo] }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    await chooseDropdown(user, "Order build queue by", "name-asc");
    const results = screen.getByRole("region", { name: "Build queue results" });
    const headings = within(results).getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Albedo", "Shenhe"]);
    expect(within(headings[0]!.closest("article")!).getByText("2", { selector: ".rank" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move Albedo up" })).not.toBeInTheDocument();

    await chooseDropdown(user, "Order build queue by", "queue");
    expect(within(results).getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Shenhe", "Albedo"]);
    expect(screen.getByRole("button", { name: "Move Albedo up" })).toBeInTheDocument();
  });

  it("sorts release versions numerically instead of lexicographically", async () => {
    const user = userEvent.setup();
    const older = { ...shenhe, id: "older", characterId: "older", name: "Version Seven Nine", releaseVersion: "7.9", orderIndex: 0 };
    const newer = { ...shenhe, id: "newer", characterId: "newer", name: "Version Seven Ten", releaseVersion: "7.10", orderIndex: 1 };
    render(<App initialData={{ ...dashboard, queue: [older, newer] }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    await chooseDropdown(user, "Order build queue by", "version-desc");
    const headings = within(screen.getByRole("region", { name: "Build queue results" })).getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Version Seven Ten", "Version Seven Nine"]);
  });

  it("shows known dates and Resin estimates before unavailable ones without moving the queue", async () => {
    const user = userEvent.setup();
    const blocked = { ...shenhe, estimate: { ...shenhe.estimate, expectedResin: 0, completionDate: "",
      blockers: ["missing-canonical-requirements"] } };
    const ready = { ...zhongli, ready: true };
    render(<App initialData={{ ...dashboard, queue: [blocked, ready] }} client={client} />, "/planner");
    const names = () => within(screen.getByRole("region", { name: "Build queue results" }))
      .getAllByRole("heading", { level: 2 }).map(heading => heading.textContent);
    for (const sort of ["finish", "resin-asc", "resin-desc", "ready"]) {
      await chooseDropdown(user, "Order build queue by", sort);
      expect(names()).toEqual(["Zhongli", "Shenhe"]);
    }
    await chooseDropdown(user, "Order build queue by", "queue");
    expect(names()).toEqual(["Shenhe", "Zhongli"]);
    expect(sent).toHaveLength(0);
  });

  it("orders prereleases by preview version and Wishlist by newest release", async () => {
    const preview = (name: string, version: string): ApiQueueItem => ({ ...shenhe, name, version,
      id: name, characterId: name, releaseVersion: null, releaseState: "prerelease", status: "wishlist" });
    const inactivePlans = [preview("Alpha", "7.9"), preview("Beta", "7.10")];
    render(<App initialData={{ ...dashboard, inactivePlans }} client={rosterClient([zhongli, ...inactivePlans])} />, "/characters");
    const names = (label: string) => within(screen.getByRole("region", { name: label }))
      .getAllByRole("heading", { level: 2 }).map(heading => heading.textContent);
    await screen.findByRole("region", { name: "Characters results" });
    expect(names("Characters results")).toEqual(["Beta", "Alpha", "Zhongli"]);
    await userEvent.click(screen.getByRole("link", { name: "Planner" }));
    await userEvent.click(screen.getByRole("button", { name: /^Wishlist/ }));
    expect(names("Wishlist results")).toEqual(["Beta", "Alpha"]);
  });

  it("sorts the roster by debut patch even when the source snapshot versions match", async () => {
    const user = userEvent.setup();
    const unknown = { ...shenhe, id: "unknown", name: "Unknown release", releaseVersion: null };
    render(<App initialData={{ ...dashboard, queue: [unknown, shenhe, zhongli] }} client={rosterClient([unknown, shenhe, zhongli])} />);

    await user.click(screen.getByRole("link", { name: "Characters" }));
    const order = await screen.findByRole("combobox", { name: "Order characters by" });
    const results = screen.getByRole("region", { name: "Characters results" });
    const names = () => within(results).getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

    await chooseDropdown(user, order, "version-asc");
    expect(names()).toEqual(["Zhongli", "Shenhe", "Unknown release"]);
    expect(within(results).getByText("Released · v1.1")).toBeInTheDocument();
    expect(within(results).getByText("Released · v2.4")).toBeInTheDocument();

    await chooseDropdown(user, order, "version-desc");
    expect(names()).toEqual(["Shenhe", "Zhongli", "Unknown release"]);
  });

  it("appends successive infinite-scroll batches for large collections without pagination controls", async () => {
    const user = userEvent.setup();
    const queue = Array.from({ length: 25 }, (_, index) => ({
      ...shenhe,
      id: `plan-${index + 1}`,
      characterId: `character-${index + 1}`,
      name: `Character ${index + 1}`,
      orderIndex: index,
    }));
    render(<App initialData={{ ...dashboard, queue }} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    expect(screen.queryByRole("navigation", { name: /pagination/i })).not.toBeInTheDocument();
    expect(screen.getByText("Showing 10 of 25")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more build queue" }));
    expect(screen.getByText("Showing 20 of 25")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more build queue" }));
    expect(screen.getByText("Showing 25 of 25")).toBeInTheDocument();
    expect(screen.getByText("All 25 items shown")).toBeInTheDocument();
  });

  it("uses the same infinite-scroll contract for roster, planner and inventory lists", async () => {
    const user = userEvent.setup();
    const queue = Array.from({ length: 18 }, (_, index) => ({
      ...shenhe,
      id: `plan-${index + 1}`,
      characterId: `character-${index + 1}`,
      name: `Character ${index + 1}`,
      orderIndex: index,
    }));
    const inventoryItems = Array.from({ length: 12 }, (_, index) => ({
      ...dashboard.inventoryItems[0]!,
      materialId: `material-${index + 1}`,
      name: `Material ${index + 1}`,
    }));
    render(<App initialData={{ ...dashboard, queue, inventoryItems }} client={rosterClient(queue)} />);
    const primary = screen.getByRole("navigation", { name: "Primary navigation" });

    await user.click(within(primary).getByRole("link", { name: "Characters" }));
    expect(await screen.findByRole("button", { name: "Load more characters" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Character 15" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Character 16" })).not.toBeInTheDocument();

    await user.click(within(primary).getByRole("link", { name: "Planner" }));
    expect(screen.getByRole("button", { name: "Load more build queue" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Character 10" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Character 11" })).not.toBeInTheDocument();

    await user.click(within(primary).getByRole("link", { name: "Inventory" }));
    expect(screen.getByRole("button", { name: "Load more inventory" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Material 10" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Material 11" })).not.toBeInTheDocument();

    expect(within(primary).queryByRole("button", { name: "Progress" })).not.toBeInTheDocument();
  });

  it("provides search and contextual ordering on every primary collection", async () => {
    const user = userEvent.setup();
    const queue = Array.from({ length: 12 }, (_, index) => ({
      ...shenhe,
      id: `plan-${index + 1}`,
      characterId: `character-${index + 1}`,
      name: `Character ${index + 1}`,
      orderIndex: index,
    }));
    const inventoryItems = Array.from({ length: 12 }, (_, index) => ({
      ...dashboard.inventoryItems[0]!,
      materialId: `material-${index + 1}`,
      name: `Material ${index + 1}`,
      kind: index % 2 === 0 ? "talent-book" : "boss-drop",
    }));
    const domainRows = Array.from({ length: 12 }, (_, index) => ({
      family: index % 2 === 0 ? "domainMastery" : "domainForgery",
      key: String(index + 1),
      payload: JSON.stringify({ difficulty: index + 1, sampleRuns: 100 + index, resinCost: 20, grades: [{ grade: 1, mean: 2, min: 1, max: 3 }] }),
    }));
    render(<App initialData={{ ...dashboard, queue, inventoryItems, capturedRates: [{ ...dashboard.capturedRates[0]!, rows: domainRows }] }} client={client} />);
    const primary = screen.getByRole("navigation", { name: "Primary navigation" });

    await user.click(within(primary).getByRole("link", { name: "Characters" }));
    expect(await screen.findByRole("searchbox", { name: "Search characters" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Order characters by" })).toBeInTheDocument();

    await user.click(within(primary).getByRole("link", { name: "Planner" }));
    expect(screen.getByRole("searchbox", { name: "Search build queue" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Order build queue by" })).toBeInTheDocument();

    await user.click(within(primary).getByRole("link", { name: "Inventory" }));
    const inventoryOrder = screen.getByRole("combobox", { name: "Order inventory by" });
    expect(inventoryOrder).toHaveAttribute("data-value", "farming");
    const inventorySearch = screen.getByRole("searchbox", { name: "Search inventory" });
    await user.type(inventorySearch, "Material 12");
    expect(screen.getByRole("heading", { name: "Material 12" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Material 1" })).not.toBeInTheDocument();

    await user.click(within(primary).getByRole("link", { name: "Domains" }));
    expect(screen.getByRole("searchbox", { name: "Search domains rate table" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Order domains rate table by" })).toBeInTheDocument();

    expect(within(primary).queryByRole("button", { name: "Progress" })).not.toBeInTheDocument();
  });

  it("prioritizes today's unchecked work and active shortages over large balances", async () => {
    const user = userEvent.setup();
    const task = { planId: shenhe.id, id: "boss", sourceId: "ice", materialId: "fins", materialName: "Fins",
      kind: "eliteBoss" as const, imageUrl: null, day: dashboard.today.day, checked: false, resin: 40, discounts: 0, runs: 1 };
    const today = { ...dashboard.today, tasks: [
      { ...task, checked: true, id: "ley", kind: "moraLey" as const, materialId: "mora", materialName: "Mora" }, task,
    ] };
    const inventoryItems = [dashboard.inventoryItems[0]!,
      { ...dashboard.inventoryItems[0]!, materialId: "fins", name: "Fins", kind: "boss-drop", needed: [2] },
      { ...dashboard.inventoryItems[0]!, materialId: "books", name: "Books", kind: "talent-book", needed: [0] }];
    render(<App initialData={{ ...dashboard, today, inventoryItems }} client={client} />);
    expect(screen.getAllByRole("checkbox")[0]).not.toBeChecked();
    await user.click(screen.getByRole("link", { name: "Inventory" }));
    const names = () => within(screen.getByRole("region", { name: "Inventory results" }))
      .getAllByRole("heading", { level: 2 }).map(heading => heading.textContent);
    expect(names()).toEqual(["Fins", "Mora", "Books"]);
    await chooseDropdown(user, "Order inventory by", "needed-desc");
    expect(names()).toEqual(["Mora", "Fins", "Books"]);
  });

  it("loads domain and boss rate rows independently via infinite scroll", async () => {
    const user = userEvent.setup();
    const domainRows = Array.from({ length: 12 }, (_, index) => ({
      family: "domainMastery",
      key: String(index + 1),
      payload: JSON.stringify({ difficulty: index + 1, sampleRuns: 100 + index, resinCost: 20, grades: [{ grade: 1, mean: 2, min: 1, max: 3 }] }),
    }));
    const bossRows = Array.from({ length: 12 }, (_, index) => ({
      family: "eliteBoss",
      key: String(index),
      payload: JSON.stringify({ worldLevel: index, sampleRuns: 200 + index, resinCost: 40, gemEquivalentMean: 8, bossMaterial: { mean: 2.5, min: 2, max: 3 } }),
    }));
    const capturedRates = [{ ...dashboard.capturedRates[0]!, rows: [...domainRows, ...bossRows] }];
    render(<App initialData={{ ...dashboard, capturedRates }} client={client} />);
    const primary = screen.getByRole("navigation", { name: "Primary navigation" });

    await user.click(within(primary).getByRole("link", { name: "Domains" }));
    expect(screen.getByRole("button", { name: "Load more domains rate table" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "DL 12" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "DL 2" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load more domains rate table" }));
    expect(screen.getByRole("cell", { name: "DL 2" })).toBeInTheDocument();

    await user.click(within(primary).getByRole("link", { name: "Bosses" }));
    expect(screen.getByRole("button", { name: "Load more bosses rate table" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "WL 11" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "WL 1" })).not.toBeInTheDocument();
  });

  it("previews partial character, talent and weapon upgrades before applying and undoing the single spend", async () => {
    const user = userEvent.setup();
    const after = { ...dashboard, revision: 2, undoMaterialPlanId: shenhe.id, queue: [
      { ...shenhe, status: "in-progress" as const, current: { ...shenhe.current, level: 81 },
        weapon: { ...shenhe.weapon!, currentLevel: 82 } },
    ] };
    const costs = { materialId: "mora", required: [80_000], available: [100_000], spend: [80_000], missing: [0], crafted: [0] };
    const send = vi.fn(async (_method: string, _path: string, body: { action: string }) =>
      body.action === "preview" ? { canApply: true, materials: [costs] } : body.action === "apply" ? after : dashboard);
    render(<App client={{ ...client, send: send as Api["send"] }} initialData={dashboard} />, "/planner");
    await user.click(within(screen.getByRole("article", { name: "Shenhe plan" })).getByRole("button", { name: "Use Materials" }));
    const dialog = within(screen.getByRole("dialog", { name: "Use Materials" }));
    const confirm = dialog.getByRole("button", { name: "Confirm upgrade" });
    expect(confirm).toBeDisabled();
    await chooseDropdown(user, "Character level", "81");
    await chooseDropdown(user, "Skill", "9");
    await chooseDropdown(user, "Weapon level", "82");
    expect(confirm).toBeDisabled();
    expect(await dialog.findByText("Ready to use")).toBeVisible();
    const table = within(dialog.getByRole("table", { name: "Inventory costs" }));
    expect(table.getAllByRole("columnheader").map(cell => cell.textContent)).toEqual(["Material", "Available", "Cost"]);
    expect(dialog.getByText("80,000")).toBeVisible();
    const path = "/api/character-plans/shenhe/materials";
    const upgrade = { revision: 1, character: { level: 81, ascension: 6, talents: [8, 9, 8] }, weapon: { level: 82, ascension: 6 } };
    expect(send).toHaveBeenLastCalledWith("POST", path, { action: "preview", ...upgrade });
    await user.click(confirm);
    expect(send).toHaveBeenLastCalledWith("POST", path, { action: "apply", ...upgrade });
    expect(await screen.findByRole("button", { name: "Undo upgrade" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(send).toHaveBeenLastCalledWith("POST", path, { action: "undo", revision: 2 });
    expect(screen.getByText("Upgrade undone. Progress and inventory restored.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Undo upgrade" })).toBeNull();
  });

  it("shows crafting inputs and total deductions on demand without dismissing Use Materials", async () => {
    const user = userEvent.setup();
    const core = { materialId: "core", required: [30, 74, 12], available: [341, 162, 2], spend: [30, 104, 2], missing: [0, 0, 0], crafted: [0, 0, 10] };
    const mora = { materialId: "mora", required: [100], available: [500], spend: [100], missing: [0], crafted: [0] };
    const inventoryItems = [...dashboard.inventoryItems, { ...dashboard.inventoryItems[0]!, materialId: "core", kind: "enemy-drop", name: "Chimeric Core" }];
    const send = vi.fn().mockResolvedValue({ canApply: true, materials: [core, mora] });
    render(<App client={{ ...client, send }} initialData={{ ...dashboard, inventoryItems, queue: [shenhe] }} />, "/planner");
    await user.click(screen.getByRole("button", { name: "Use Materials" }));
    const dialog = within(screen.getByRole("dialog", { name: "Use Materials" }));
    await chooseDropdown(user, "Skill", "9");
    const info = await dialog.findByRole("button", { name: "Crafting details for Chimeric Core" });
    expect(dialog.queryByRole("button", { name: "Crafting details for Mora" })).toBeNull();
    const table = within(dialog.getByRole("table", { name: "Inventory costs" }));
    expect(table.getAllByRole("columnheader").map(cell => cell.textContent)).toEqual(["Material", "Tier", "Available", "Cost"]);
    expect(table.getByRole("rowheader", { name: "Chimeric Core" })).toHaveAttribute("rowspan", "3");
    expect(table.getAllByRole("row").slice(1).map(row => within(row).getAllByRole("cell").map(cell => cell.textContent))).toEqual([
      ["T3", "2", "12"], ["T2", "162", "74"], ["T1", "341", "30"], ["—", "500", "100"],
    ]);
    expect(screen.queryByText("Total from inventory")).toBeNull();
    await user.hover(info);
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("T2 ×30 → T3 ×10");
    expect(tooltip).toHaveTextContent("T3 ×2 · T2 ×104 · T1 ×30");
    expect(info).toHaveAttribute("aria-describedby", tooltip.id);
    await user.unhover(info);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    await user.click(info);
    expect(screen.getByRole("tooltip")).toBeVisible();
    await user.click(info);
    expect(screen.queryByRole("tooltip")).toBeNull();
    await user.tab();
    await user.tab({ shift: true });
    expect(info).toHaveFocus();
    expect(screen.getByRole("tooltip")).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Use Materials" })).toBeVisible();
    expect(dialog.getByRole("combobox", { name: "Skill" })).toHaveAttribute("data-value", "9");
    expect(dialog.getByRole("button", { name: "Confirm upgrade" })).toBeEnabled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps the short cost inline and reveals the missing amount from the warning button", async () => {
    const user = userEvent.setup();
    const plant = { materialId: "plant", required: [108], available: [107], spend: [107], missing: [1], crafted: [0] };
    const inventoryItems = [{ ...dashboard.inventoryItems[0]!, materialId: "plant", kind: "local-specialty", name: "Fairy Wormwood" }];
    const send = vi.fn().mockResolvedValue({ canApply: false, materials: [plant] });
    render(<App client={{ ...client, send }} initialData={{ ...dashboard, inventoryItems, queue: [shenhe] }} />, "/planner");
    await user.click(screen.getByRole("button", { name: "Use Materials" }));
    const dialog = within(screen.getByRole("dialog"));
    await chooseDropdown(user, "Character level", "81");
    const warning = await dialog.findByRole("button", { name: "Fairy Wormwood, 108 required, 1 short" });
    expect(warning).toHaveTextContent(/^108$/);
    expect(dialog.getByText("107")).toBeVisible();
    expect(dialog.queryByText("Short 1")).toBeNull();
    expect(screen.queryByRole("tooltip")).toBeNull();
    await user.hover(warning);
    expect(screen.getByRole("tooltip")).toHaveTextContent("1 more needed");
    expect(screen.getByRole("tooltip")).toHaveTextContent("107 of 108 available");
    await user.click(dialog.getByText("107"));
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(dialog.getByRole("button", { name: "Confirm upgrade" })).toBeDisabled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps a late preview from authorizing a different selection and shows reserved stock and actual crafting inputs", async () => {
    const user = userEvent.setup();
    let finish!: (value: unknown) => void;
    const late = new Promise(resolve => { finish = resolve; });
    const costs = { materialId: "books", required: [0, 3, 0], available: [6, 0, 0], spend: [6, 0, 0], missing: [0, 1, 0], crafted: [0, 2, 0] };
    const send = vi.fn().mockReturnValueOnce(late).mockResolvedValue({ canApply: false, materials: [costs] });
    render(<App client={{ ...client, send }} initialData={dashboard} />, "/planner");
    await user.click(within(screen.getByRole("article", { name: "Zhongli plan" })).getByRole("button", { name: "Use Materials" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.queryByRole("combobox", { name: "Weapon level" })).toBeNull();
    expect(dialog.getByRole("combobox", { name: "Skill" })).toBeDisabled();
    await chooseDropdown(user, "Character ascension", "3");
    expect(dialog.getByRole("combobox", { name: "Character level" })).toHaveAttribute("data-value", "50");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await chooseDropdown(user, "Skill", "3");
    const warning = await dialog.findByRole("button", { name: "books T2, 3 required, 1 short" });
    await act(async () => { finish({ canApply: true, materials: [] }); await late; });
    expect(dialog.getByRole("button", { name: "Confirm upgrade" })).toBeDisabled();
    await user.click(warning);
    expect(screen.getByRole("tooltip")).toHaveTextContent("2 of 3 available after crafting");
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("button", { name: "Crafting details for books" }));
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("T1 ×6 → T2 ×2");
    expect(within(tooltip).getByText("T1 ×6")).toBeVisible();
    expect(dialog.getByText(/reserved for earlier plans/)).toBeVisible();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("edits current, target, priority, and owned weapon in one plan mutation", async () => {
    const user = userEvent.setup(); render(<App initialData={dashboard} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    await user.click(screen.getAllByRole("button", { name: "Edit plan" })[0]!);
    const weapon = await screen.findByRole("combobox", { name: "Owned / planned weapon" });
    await waitFor(() => expect(weapon).toBeEnabled());
    expect(weapon).toHaveAttribute("data-value", "13507");
    await chooseDropdown(user, "Priority", "Later");
    await chooseDropdown(user, "Current level", "79");
    await chooseDropdown(user, "Current ascension", "5");
    await chooseDropdown(user, "Target level", "85");
    await chooseDropdown(user, "Target normal attack", "10");
    await chooseDropdown(user, "Current weapon level", "75");
    await chooseDropdown(user, "Current weapon ascension", "5");
    await chooseDropdown(user, "Target weapon level", "85");
    await chooseDropdown(user, "Refinement", "3");
    await user.click(screen.getByRole("button", { name: "Save progress and target" }));
    expect(sent).toContainEqual({
      method: "PATCH", path: "/api/character-plans/shenhe",
      body: {
        priority: "Later", roleLabel: shenhe.roleLabel,
        current: { level: 79, ascension: 5, talents: [8, 8, 8] },
        target: { level: 85, ascension: 6, talents: [10, 9, 9] },
        weapon: { instanceId: "weapon-1", weaponId: "13507", currentLevel: 75, currentAscension: 5, targetLevel: 85, targetAscension: 6, refinement: 3 },
      },
    });
  });

  it("presents Current and Target as custom dropdowns initialized to saved progress", async () => {
    const user = userEvent.setup();
    render(<App initialData={dashboard} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    await user.click(screen.getAllByRole("button", { name: "Edit plan" })[0]!);

    const dialog = screen.getByRole("dialog", { name: "Edit Shenhe" });
    const portrait = within(dialog).getByAltText("Shenhe portrait");
    expect(portrait).toHaveAttribute("src", "/api/assets/avatar/UI_AvatarIcon_Shenhe");
    fireEvent.error(portrait);
    expect(portrait).toHaveAttribute("src", expect.stringMatching(/^\/assets\/resin-runway-mark\.webp/));
    const character = within(dialog).getByRole("table", { name: "Character progress comparison" });
    expect(within(character).getByRole("columnheader", { name: "Current" })).toBeInTheDocument();
    expect(within(character).getByRole("columnheader", { name: "Target" })).toBeInTheDocument();
    expect(within(character).getAllByRole("combobox")).toHaveLength(10);
    const targetLevel = within(character).getByRole("combobox", { name: "Target level" });
    expect(targetLevel).toHaveAttribute("data-value", "90");
    await user.click(targetLevel);
    expect(within(screen.getByRole("listbox", { name: "Target level" })).getAllByRole("option")).toHaveLength(90);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "Edit Shenhe" })).toBeInTheDocument();
    expect(within(character).getByRole("combobox", { name: "Current level" })).toHaveAttribute("data-value", "80");
    expect(within(character).getByRole("combobox", { name: "Current burst" })).toHaveAttribute("data-value", "8");
    expect(within(character).getByRole("combobox", { name: "Target burst" })).toHaveAttribute("data-value", "9");

    const weapon = within(dialog).getByRole("region", { name: "Weapon progression" });
    const weaponProgress = within(weapon).getByRole("table", { name: "Weapon progress comparison" });
    expect(within(weaponProgress).getAllByRole("combobox")).toHaveLength(4);
    expect(within(weaponProgress).getByRole("combobox", { name: "Current weapon level" })).toHaveAttribute("data-value", "80");
    expect(within(weaponProgress).getByRole("combobox", { name: "Target weapon level" })).toHaveAttribute("data-value", "90");
    const refinement = within(weapon).getByRole("combobox", { name: "Refinement" });
    expect(refinement).toHaveAttribute("data-value", "1");
    await user.click(refinement);
    expect(within(screen.getByRole("listbox", { name: "Refinement" })).getAllByRole("option").map((option) => option.textContent)).toEqual(["1", "2", "3", "4", "5"]);
  });

  it.each([
    { name: "Anastasya", characterId: "10000149", signature: "Silverdawn", order: ["15517", "12438", "12517", "", "13507"] },
    { name: "Danica", characterId: "10000147", signature: "Torrents of Spring", order: ["12517", "12438", "15517", "", "13507"] },
    { name: "Shenhe", characterId: shenhe.characterId, signature: null, order: ["12438", "15517", "12517", "", "13507"] },
  ])("places the signature and prereleases first for $name without selecting them", async ({ name, characterId, signature, order }) => {
    const user = userEvent.setup();
    const preview = { ...source, channel: "prerelease" as const, version: "7.2.54", placeholder: true };
    const weapons: CatalogResponse["weapons"] = [
      { id: "12517", name: "Torrents of Spring", rarity: 5, weaponType: "WEAPON_CLAYMORE", assetUrl: null, source: preview },
      { id: "13507", name: "Calamity Queller", rarity: 5, weaponType: "WEAPON_POLE", assetUrl: null, source },
      { id: "12438", name: "Blazing Lionfang", rarity: 4, weaponType: "WEAPON_CLAYMORE", assetUrl: null, source: preview },
      { id: "15517", name: "Silverdawn", rarity: 5, weaponType: "WEAPON_BOW", assetUrl: null, source: preview },
    ];
    const plan = { ...shenhe, name, characterId, weapon: signature ? null : shenhe.weapon };
    const weaponClient: Api = { ...client, get: async <T,>(path: string) => (path.includes("weapons") ? weapons as T : client.get<T>(path)) };
    render(<App initialData={{ ...dashboard, queue: [plan] }} client={weaponClient} />);
    await user.click(screen.getByRole("link", { name: "Planner" }));
    await user.click(screen.getByRole("button", { name: "Edit plan" }));

    const picker = screen.getByRole("combobox", { name: "Owned / planned weapon" });
    await waitFor(() => expect(picker).toBeEnabled());
    expect(picker).toHaveAttribute("data-value", plan.weapon?.weaponId ?? "");
    await user.click(picker);
    const listbox = screen.getByRole("listbox", { name: "Owned / planned weapon" });
    await within(listbox).findByRole("option", { name: /Blazing Lionfang.*Prerelease/ });
    expect(within(listbox).getAllByRole("option").map((option) => option.getAttribute("data-value"))).toEqual(order);
    if (signature) expect(within(listbox).getByRole("option", { name: `${signature} · 5-star · Signature · Prerelease` })).toBeInTheDocument();
    else expect(within(listbox).queryByRole("option", { name: /Signature/ })).not.toBeInTheDocument();
  });

  it("selects Cryo as a Traveler element profile without losing the entered plan progress", async () => {
    const user = userEvent.setup();
    const traveler = {
      ...shenhe,
      id: "traveler-plan",
      characterId: "10000134",
      name: "Traveler",
      imageUrl: "https://api.lunaris.moe/data/assets/avataricon/UI_AvatarIcon_PlayerBoy.webp",
      current: { level: 90, ascension: 6, talents: [1, 4, 3] as [number, number, number] },
      target: { level: 90, ascension: 6, talents: [1, 10, 10] as [number, number, number] },
      weapon: null,
      source: { ...source, placeholder: true },
    };
    const travelerClient: Api = {
      ...client,
      get: async <T,>(path: string) => path.includes("weapons") ? [] as T : [
        { id: "10000005_ANEMO", name: "Traveler · Anemo", releaseState: "released", version: "7.0.0", assetUrl: traveler.imageUrl, source },
        { id: "10000005_CRYO", name: "Traveler · Cryo", releaseState: "released", version: "7.0.0", assetUrl: traveler.imageUrl, source },
      ] as T,
    };
    render(<App initialData={{ ...dashboard, queue: [traveler] }} client={travelerClient} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    await user.click(screen.getAllByRole("button", { name: "Edit plan" })[0]!);
    const travelerPicker = await screen.findByRole("combobox", { name: "Traveler element" });
    await waitFor(() => expect(travelerPicker).toBeEnabled());
    await chooseDropdown(user, travelerPicker, "10000005_CRYO");
    await user.click(screen.getByRole("button", { name: "Save progress and target" }));

    expect(sent).toContainEqual(expect.objectContaining({
      method: "PATCH",
      path: "/api/character-plans/traveler-plan",
      body: expect.objectContaining({
        characterId: "10000005_CRYO",
        current: expect.objectContaining({ level: 90, talents: [1, 4, 3] }),
        target: expect.objectContaining({ level: 90, talents: [1, 10, 10] }),
      }),
    }));
  });

  it("adds a character from the released/prerelease catalog", async () => {
    const user = userEvent.setup(); render(<App initialData={dashboard} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    await user.click(screen.getByRole("button", { name: "Add character" }));
    await user.click(screen.getByRole("option", { name: /Fischl/ }));
    await user.click(screen.getByRole("button", { name: "Add plan" }));
    expect(sent).toContainEqual({ method: "POST", path: "/api/character-plans", body: { characterId: "10000031" } });
  });

  it.each(["catalog", "material guide"])("adds the selected prerelease from the %s directly to the queue", async (entryPoint) => {
    const user = userEvent.setup();
    const anastasya: ApiQueueItem = {
      ...shenhe, id: "anastasya-plan", name: "Anastasya", characterId: "10000991",
      releaseState: "prerelease", releaseVersion: null, weapon: null, version: "7.2.54",
    };
    const fischl: ApiQueueItem = { ...shenhe, id: "fischl", name: "Fischl", characterId: "10000031", status: "wishlist" };
    const initialData: DashboardViewModel = {
      ...dashboard, queue: [{ ...shenhe, status: "in-progress" }], inactivePlans: [{ ...zhongli, status: "done" }, fischl],
    };
    const state = { ...initialData, revision: 2, queue: [...initialData.queue, anastasya] };
    const roster = rosterClient([...state.queue, ...state.inactivePlans].map((plan) => ({ ...plan, id: plan.characterId })));
    const catalogClient: Api = {
      ...roster,
      get: async <T,>(path: string) => path.endsWith("/material-guide")
        ? { status: "unavailable", ascension: [], talents: [], common: [] } as T : roster.get<T>(path),
      send: async <T,>(method: Parameters<Api["send"]>[0], path: string, body?: unknown) => {
        await client.send(method, path, body);
        return (path === "/api/character-plans" ? { state } : { changed: false }) as T;
      },
    };
    render(<App initialData={initialData} client={catalogClient} />);
    await user.click(screen.getByRole("link", { name: "Characters" }));
    await screen.findByRole("heading", { name: "Shenhe", level: 2 });
    const card = (name: string) => within(screen.getByRole("heading", { name, level: 2 }).closest("article")!);
    expect(card("Shenhe").getByText("In Progress")).toBeVisible();
    expect(card("Zhongli").getByText("Done")).toBeVisible();
    expect(card("Fischl").getByText("Wishlist")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add to plan: Zhongli" })).not.toBeInTheDocument();
    if (entryPoint === "material guide") await user.click(screen.getByRole("link", { name: "View Anastasya material guide" }));

    await user.click(screen.getByRole("button", { name: "Add to plan: Anastasya" }));

    const character = entryPoint === "material guide"
      ? within(screen.getByRole("article", { name: "Anastasya" })) : card("Anastasya");
    expect(await character.findByText("Queued")).toBeVisible();
    expect(character.queryByRole("button", { name: "Add to plan: Anastasya" })).not.toBeInTheDocument();
    expect(screen.getByText("Anastasya added to the build queue.")).toBeVisible();
    expect(sent.filter(({ path }) => path === "/api/character-plans")).toEqual([
      { method: "POST", path: "/api/character-plans", body: { characterId: anastasya.characterId } },
    ]);
    if (entryPoint === "material guide") {
      await user.click(screen.getByRole("button", { name: "Back to characters" }));
      expect(card("Anastasya").getByText("Queued")).toBeVisible();
    }
    await user.click(screen.getByRole("link", { name: "Planner" }));
    expect(screen.getByRole("heading", { name: "Anastasya" })).toBeVisible();
  });

  it("keeps an empty planner empty until a character is explicitly added", async () => {
    const user = userEvent.setup();
    render(<App initialData={{ ...dashboard, queue: [], inactivePlans: [] }} client={client} />);
    await user.click(screen.getByRole("link", { name: "Planner" }));
    expect(screen.queryByRole("button", { name: /Set a goal in Wishlist/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Choose a character" }));
    expect(await screen.findByRole("option", { name: /Fischl/ })).toBeVisible();
    expect(screen.getByRole("button", { name: "Save to Wishlist" })).toBeDisabled();
    expect(sent).toEqual([]);
  });

  it("only saves the character explicitly selected for Wishlist", async () => {
    const user = userEvent.setup();
    const rows = [
      { id: shenhe.characterId, name: shenhe.name, releaseState: "released", version: "7.0.0", assetUrl: shenhe.imageUrl, source },
      { id: "10000031", name: "Fischl", releaseState: "released", version: "7.0.0", assetUrl: "fischl.webp", source },
      { id: "10000143", name: "Vesna", releaseState: "prerelease", version: "7.0.50", assetUrl: "vesna.webp", source: { ...source, channel: "prerelease", placeholder: true } },
    ];
    const { router } = render(<App initialData={dashboard} client={{ ...client, get: async <T,>() => rows as T }} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    await user.click(screen.getByRole("button", { name: "Add character" }));
    expect(await screen.findByText("2 of 3 catalog characters are not in your plans.")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Shenhe/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add all/i })).not.toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save to Wishlist" });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole("option", { name: /Vesna/ }));
    expect(sent).toEqual([]);
    await user.click(save);
    expect(router.state.location.pathname).toBe("/planner/wishlist");
    expect(router.state.historyAction).toBe("REPLACE");
    const levelOne = { level: 1, ascension: 0, talents: [1, 1, 1] };
    expect(sent).toEqual([{ method: "POST", path: "/api/character-plans",
      body: { characterId: "10000143", intentTier: "wishlist", priority: "Later", current: levelOne, target: levelOne } }]);
  });

  it("loads the character catalog via infinite scroll and resets loaded count when search changes", async () => {
    const user = userEvent.setup();
    const catalogClient: Api = {
      ...client,
      get: async <T,>() => Array.from({ length: 23 }, (_, index) => ({
        id: `catalog-${index + 1}`,
        name: `Catalog ${index + 1}`,
        releaseState: "released",
        version: "7.0.0",
        assetUrl: `catalog-${index + 1}.webp`,
        source,
      })) as T,
    };
    render(<App initialData={dashboard} client={catalogClient} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    await user.click(screen.getByRole("button", { name: "Add character" }));
    expect(await screen.findByText("Showing 10 of 23")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Catalog 10/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Catalog 11/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more character catalog" }));
    expect(screen.getByRole("option", { name: /Catalog 11/ })).toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "Search character catalog" }), "Catalog 1");
    expect(screen.getByText("Showing 10 of 11 results · 23 total")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^Catalog 1Released/ })).toBeInTheDocument();
  });

  it("defaults to newest version across released and prerelease characters and allows narrowing", async () => {
    const user = userEvent.setup();
    const catalogClient: Api = {
      ...client,
      get: async <T,>() => ([
        { id: "albedo", name: "Albedo", releaseState: "released", releaseVersion: "1.2", version: "7.2.0", assetUrl: "albedo.webp", source },
        { id: "mitya", name: "Mitya", releaseState: "released", releaseVersion: "7.2", version: "7.2.0", assetUrl: "mitya.webp", source },
        { id: "anastasya", name: "Anastasya", releaseState: "prerelease", releaseVersion: null, version: "7.2.54", assetUrl: "anastasya.webp", source: { ...source, channel: "prerelease", placeholder: true } },
      ]) as T,
    };
    render(<App initialData={dashboard} client={catalogClient} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));

    await user.click(screen.getByRole("button", { name: "Add character" }));
    const characterNames = () => within(screen.getByRole("listbox", { name: "Character catalog" }))
      .getAllByRole("option").map((option) => option.querySelector("strong")?.textContent);
    const order = await screen.findByRole("combobox", { name: "Order character catalog by" });
    expect(order).toHaveAttribute("data-value", "version-desc");
    expect(characterNames()).toEqual(["Anastasya", "Mitya", "Albedo"]);
    await chooseDropdown(user, order, "name-desc");
    expect(characterNames()).toEqual(["Mitya", "Anastasya", "Albedo"]);
    await user.click(screen.getByRole("button", { name: "Filter character catalog" }));
    expect(screen.getByRole("checkbox", { name: "Prerelease" })).toBeChecked();
    const released = screen.getByRole("checkbox", { name: "Released" });
    expect(released).toBeChecked();
    await user.click(within(screen.getByRole("group", { name: "Character catalog filters" })).getByText("Released"));
    expect(released).not.toBeChecked();
    expect(characterNames()).toEqual(["Anastasya"]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Character catalog filters" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Add character" })).toBeInTheDocument();
  });

  it("opens the full World Level pill using the shared Dropdown and saves a selected level", async () => {
    const user = userEvent.setup();
    render(<App initialData={dashboard} client={client} />);

    expect(screen.queryByRole("button", { name: "Open settings" })).not.toBeInTheDocument();
    const trigger = screen.getByRole("combobox", { name: "World Level 8" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const options = screen.getByRole("listbox", { name: "World Level options" });
    await user.click(within(options).getByRole("option", { name: "World Level 10, rates not configured" }));
    await waitFor(() => expect(sent).toContainEqual({ method: "PATCH", path: "/api/settings", body: { worldLevel: 10 } }));
  });

  it("updates derived inventory and renders captured rate tables", async () => {
    const user = userEvent.setup(); render(<App initialData={dashboard} client={client} />);
    await user.click(within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", { name: "Inventory" }));
    const owned = screen.getByLabelText("Mora owned"); await user.clear(owned); await user.type(owned, "200000"); await user.tab();
    expect(sent.some((entry) => entry.path === "/api/inventory/mora")).toBe(true);
    await user.click(within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", { name: "Domains" }));
    expect(screen.getByRole("cell", { name: "2,952" })).toBeInTheDocument();
    expect(screen.getByText(/Artifacts and Domains of Blessing are excluded/)).toBeInTheDocument();
  });

  it("records each elite boss run explicitly and lets the player opt in to WL9 statistics", async () => {
    const task = { day: dashboard.today.day, id: "elite", planId: shenhe.id, checked: false,
      materialName: "Shivada Jade", materialId: "jade", imageUrl: null, kind: "eliteBoss" as const,
      elite: { bossMaterialId: "fin", gemMaterialId: "jade", worldLevel: 9 },
      sourceId: "coral-defender", runs: 2, resin: 80, discounts: 0 };
    const eliteMaterials = [
      { materialId: "fin", kind: "boss-drop", name: "False Fin", imageUrl: null },
      { materialId: "jade", kind: "gem", name: "Shivada Jade Sliver", imageUrl: null },
      { materialId: "amethyst", kind: "gem", name: "Vajrada Amethyst", imageUrl: null },
    ];
    const initial = { ...dashboard, eliteMaterials, today: { ...dashboard.today, tasks: [task] } };
    const marked = { ...initial, revision: 2, today: { ...initial.today, spent: 80, tasks: [{ ...task, checked: true }] } };
    const eliteDrops = { boss: [3, 4], share: true, gems: [
      { materialId: "jade", amounts: [0, 3, 0, 1] }, { materialId: "amethyst", amounts: [2, 0, 0, 0] },
    ] };
    const saved = { ...marked, revision: 3, today: { ...marked.today, tasks: [{ ...task, checked: true, eliteDrops }] } };
    const send = vi.fn().mockResolvedValueOnce(marked).mockResolvedValueOnce(saved).mockResolvedValueOnce(initial);
    render(<App initialData={initial} client={{ ...client, send }} />);
    const checkbox = () => screen.getByRole("checkbox", { name: /Done today · Shenhe/ });
    fireEvent.click(checkbox());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).toBeNull());
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(checkbox());
    fireEvent.click(screen.getByRole("button", { name: "Mark done only" }));
    expect(send).toHaveBeenCalledWith("PUT", "/api/daily-tasks", { revision: 1, checked: true, day: task.day, id: "elite" });
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Add drops · Shivada Jade/ }));
    const dialog = within(screen.getByRole("dialog", { name: "Record elite boss drops" }));
    expect(dialog.getByText("False Fin")).toBeVisible();
    const consent = dialog.getByRole("checkbox", { name: /Include in WL 9/ });
    expect(consent).not.toBeChecked();
    const submit = dialog.getByRole("button", { name: "Add to Inventory" });
    fireEvent.click(within(dialog.getByRole("group", { name: "Run 1" })).getByRole("button", { name: "3" }));
    expect(submit).toBeDisabled();
    fireEvent.click(within(dialog.getByRole("group", { name: "Run 2" })).getByRole("button", { name: "4" }));
    expect(submit).toBeEnabled();
    expect(consent).not.toBeChecked();
    fireEvent.click(consent);
    fireEvent.click(dialog.getByRole("button", { name: /Add gems/ }));
    const fragment = dialog.getByLabelText("Shivada Jade Fragment received");
    fireEvent.change(fragment, { target: { value: "-5" } });
    expect(submit).toBeDisabled();
    fireEvent.change(fragment, { target: { value: "3" } });
    fireEvent.change(dialog.getByLabelText("Shivada Jade Gemstone received"), { target: { value: "1" } });
    fireEvent.click(dialog.getByRole("button", { name: /Add another element/ }));
    fireEvent.change(dialog.getByLabelText("Vajrada Amethyst Sliver received"), { target: { value: "2" } });
    fireEvent.click(submit);
    expect(send).toHaveBeenLastCalledWith("PUT", "/api/daily-tasks", { revision: 2, checked: true, day: task.day, id: "elite", eliteDrops });
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).toBeNull());
    expect(screen.getByText(/7 boss materials.*Shared/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Add drops/ })).toBeNull();
    fireEvent.click(checkbox());
    expect(send).toHaveBeenLastCalledWith("PUT", "/api/daily-tasks", { revision: 3, checked: false, day: task.day, id: "elite" });
    await waitFor(() => expect(checkbox()).not.toBeChecked());
  });

  it("shows private WL9 results and pooled statistics independently from the V2 rates", async () => {
    const user = userEvent.setup();
    const personal = { version: "personal", source: "My recorded drops", capturedAt: "", immutable: false,
      rows: [{ family: "eliteBoss", key: "fin", payload: JSON.stringify({ name: "False Fin", worldLevel: 9,
        sampleRuns: 2, resinCost: 40, bossMaterial: { mean: 3.5, min: 3, max: 4 }, threes: 1, fours: 1, gemRuns: 0 }) }] };
    const get = vi.fn().mockResolvedValue({ runs: 5, threes: 4, fours: 1, gemRuns: 2,
      slivers: 3, fragments: 2, chunks: 1, gemstones: 0 });
    render(<App initialData={{ ...dashboard, capturedRates: [...rateSets, personal] }} client={{ ...client, get }} />, "/bosses");
    await chooseDropdown(user, "Drop rate data", "My drops");
    expect(screen.getByRole("row", { name: /False Fin WL 9/ })).toHaveTextContent("3.5 boss");
    expect(screen.getByText(/Gems unreported/)).toBeVisible();
    expect(get).not.toHaveBeenCalled();
    await chooseDropdown(user, "Drop rate data", "Community");
    expect(get).toHaveBeenCalledWith("/api/rates/elite-wl9");
    expect(await screen.findByText("5 / 650")).toBeVisible();
    expect(screen.getByText("(20%)")).toBeVisible();
    expect(screen.getByText(/Gems from 2 runs/)).toBeVisible();
    await chooseDropdown(user, "Drop rate data", "Planner · V2");
    expect(screen.getByRole("row", { name: /Elite boss WL 9/ })).toHaveTextContent("126");
  });

  it("separates WL9 samples, level references, the archive and personal claims", async () => {
    const personal = { version: "personal", source: "My recorded drops", capturedAt: "", immutable: false, rows: [] };
    const user = userEvent.setup();
    render(<App initialData={{ ...dashboard, capturedRates: [...rateSets, personal] }} client={client} />, "/bosses");
    const wl9 = within(screen.getByRole("row", { name: /Elite boss WL 9/ }));
    expect(wl9.getByText("126")).toBeVisible();
    expect(wl9.getByRole("link", { name: "Observed" })).toHaveAttribute("href", expect.stringContaining("wikiwiki.jp"));
    expect(wl9.getByText(/3.0714 boss/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Load more bosses rate table" }));
    const domain = within(screen.getByRole("row", { name: /Trounce domain Lv. 90/ }));
    expect(domain.getByText("—")).toBeVisible();
    expect(domain.getByText(/2.1 weekly/)).toBeVisible();
    const switcher = screen.getByRole("combobox", { name: "Drop rate data" });
    await user.click(switcher);
    await user.click(screen.getByRole("option", { name: "Archive · V1" }));
    expect(screen.queryByText("WL 9")).toBeNull();
    expect(screen.getByText(/Weekly samples grouped by AR/)).toBeVisible();
    await user.click(switcher);
    await user.click(screen.getByRole("option", { name: "My drops" }));
    expect(screen.getByText("No drops recorded yet")).toBeVisible();
  });

  it("shows recent personal claims first and keeps unknown boss levels after known ones", async () => {
    const user = userEvent.setup();
    const claim = (name: string, bossLevel: number | null, reviewedOn: string) => ({
      family: "weeklyBoss", key: name, payload: JSON.stringify({ name, bossLevel, sampleRuns: 1, resinCost: 30,
        evidence: { kind: "Personal", source: "My claims", reviewedOn } }),
    });
    const personal = { version: "personal", source: "My recorded drops", capturedAt: "", immutable: false,
      rows: [claim("Older", 90, "2026-11-02"), claim("Unknown", null, "2026-12-01"), claim("Newer", 70, "2026-11-23")] };
    render(<App initialData={{ ...dashboard, capturedRates: [...rateSets, personal] }} client={client} />, "/bosses");
    await chooseDropdown(user, "Drop rate data", "My drops");
    const names = () => screen.getAllByRole("row").slice(1).map(row => row.children[0]?.textContent);
    expect(names()).toEqual(["Unknown", "Newer", "Older"]);
    expect(screen.getByText("Dec 1, 2026")).toBeVisible();
    await chooseDropdown(user, "Order bosses rate table by", "tier-asc");
    expect(names()).toEqual(["Newer", "Older", "Unknown"]);
  });

  it("keeps domain tiers together in both directions and compares all grades when sorting yields", async () => {
    const user = userEvent.setup();
    render(<App initialData={{ ...dashboard, capturedRates: rateSets }} client={client} />, "/domains");
    const tiers = () => screen.getAllByRole("row").slice(1).map(row => row.children[1]?.textContent);
    const descending = ["DL 45", "DL 36", "DL 28", "DL 27", "DL 40", "DL 30", "DL 21", "DL 16"];
    expect(tiers()).toEqual(descending);
    expect(screen.queryByRole("button", { name: "Resin" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Tier" }));
    expect(tiers()).toEqual(["DL 27", "DL 28", "DL 36", "DL 45", "DL 16", "DL 21", "DL 30", "DL 40"]);
    await user.click(screen.getByRole("button", { name: "Mean per run" }));
    expect(tiers()).toEqual(descending);
    expect(screen.getByText("10.25 T1 equivalent")).toBeVisible();
    await chooseDropdown(user, "Drop rate data", "Archive · V1");
    expect(tiers()).toEqual(descending);
  });

  it("keeps boss level scales separate and missing samples last even in ascending order", async () => {
    const user = userEvent.setup();
    render(<App initialData={{ ...dashboard, capturedRates: rateSets }} client={client} />, "/bosses");
    const rows = () => screen.getAllByRole("row").slice(1);
    await user.click(screen.getByRole("button", { name: "Load more bosses rate table" }));
    expect(rows().map(row => row.children[1]?.textContent)).toEqual([
      ...Array.from({ length: 10 }, (_, i) => "WL " + (9 - i)),
      "Lv. 90 · AR 50+", "Lv. 80 · AR 45+", "Lv. 70 · AR 40+",
      "Lv. 104 · WL 9", "Lv. 94 · WL 8", "Lv. 92 · WL 7", "Lv. 84 · WL 6", "Lv. 73 · WL 5",
    ]);
    await chooseDropdown(user, "Order bosses rate table by", "runs-asc");
    expect(rows()).toHaveLength(10);
    expect(rows().every(row => row.children[2]?.textContent !== "—")).toBe(true);
  });

  it("keeps the rate column sort in sync with the toolbar in both directions", async () => {
    const user = userEvent.setup();
    const rates = dashboard.capturedRates[0]!;
    const first = rates.rows[0]!;
    const second = { ...first, key: "25", payload: JSON.stringify({ sampleRuns: 320, resinCost: 20 }) };
    const capturedRates = [{ ...rates, rows: [second, first] }];
    render(<App initialData={{ ...dashboard, capturedRates }} client={client} />, "/domains");
    const heading = screen.getByRole("button", { name: "Runs sampled" });
    const ordering = screen.getByRole("combobox", { name: "Order domains rate table by" });
    await user.click(heading);
    expect(heading.closest("th")).toHaveAttribute("aria-sort", "descending");
    expect(ordering).toHaveTextContent("Runs sampled · Highest");
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("2,952");
    await user.click(heading);
    expect(heading.closest("th")).toHaveAttribute("aria-sort", "ascending");
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("320");
    await user.click(ordering);
    await user.click(screen.getByRole("option", { name: "Highest tier by type" }));
    expect(heading.closest("th")).not.toHaveAttribute("aria-sort");
    expect(screen.getByRole("button", { name: "Tier" }).closest("th")).toHaveAttribute("aria-sort", "descending");
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("DL 45");
  });

  it("updates every stored crafting tier instead of collapsing inventory to tier one", async () => {
    const user = userEvent.setup();
    const tiered = { ...dashboard, inventoryItems: [{ ...dashboard.inventoryItems[0]!, materialId: "prosperity", name: "Teachings of Prosperity", kind: "talent-book", owned: [1, 2, 3], needed: [0, 4, 1], crafted: [0, 0, 2] }] };
    render(<App initialData={tiered} client={client} />);
    await user.click(within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", { name: "Inventory" }));
    const shortage = screen.getByLabelText("Teachings of Prosperity still needed by tier");
    expect(shortage).toHaveTextContent(/^1T34T2$/);
    expect(screen.getAllByLabelText(/Teachings of Prosperity tier \d owned/).map(input => input.getAttribute("aria-label")))
      .toEqual([3, 2, 1].map(tier => `Teachings of Prosperity tier ${tier} owned`));
    await user.click(screen.getByText("3:1 craft"));
    const tooltip = screen.getByRole("tooltip");
    expect(within(tooltip).getByRole("row", { name: "Grade Can craft Still needed" })).toBeInTheDocument();
    expect(within(tooltip).getByRole("row", { name: "Tier 2 0 4" })).toBeInTheDocument();
    expect(within(tooltip).getByRole("row", { name: "Tier 3 +2 1" })).toBeInTheDocument();
    expect(within(tooltip).getAllByRole("rowheader").map(cell => cell.textContent)).toEqual(["Tier 3", "Tier 2"]);
    expect(tooltip).toHaveTextContent("Still needed in Tier 1 units ≈ 21");
    const tierTwo = screen.getByLabelText("Teachings of Prosperity tier 2 owned");
    await user.clear(tierTwo); await user.type(tierTwo, "7"); await user.tab();
    expect(sent).toContainEqual({ method: "PUT", path: "/api/inventory/prosperity", body: { amounts: [1, 7, 3] } });
  });

  it("waits until focus leaves a cleared surplus card before removing it", async () => {
    const user = userEvent.setup();
    const gem = { ...dashboard.inventoryItems[0]!, materialId: "104151", name: "Vayuda Turquoise Sliver",
      kind: "gem", owned: [0, 0, 0, 1], needed: [] };
    const initial = { ...dashboard, inventory: { "104151": gem.owned }, inventoryItems: [gem] };
    const cleared = { ...initial, inventory: {}, inventoryItems: [] };
    render(<App initialData={initial} client={{ ...client, getBootstrap: async () => cleared }} />);
    await user.click(within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", { name: "Inventory" }));
    await user.click(screen.getByLabelText("Vayuda Turquoise Sliver tier 4 owned"));
    await user.keyboard("0{Tab}");
    await screen.findByText("Vayuda Turquoise Sliver inventory saved.");
    expect(sent).toContainEqual({ method: "PUT", path: "/api/inventory/104151", body: { amounts: [0, 0, 0, 0] } });
    expect(screen.getByLabelText("Vayuda Turquoise Sliver tier 3 owned")).toHaveFocus();
    await user.click(screen.getByRole("searchbox", { name: "Search inventory" }));
    expect(screen.queryByText("Vayuda Turquoise Sliver")).not.toBeInTheDocument();
    expect(screen.getByText("No matching results")).toBeVisible();
  });

  it("keeps focus and typed values across tiers when saving updates Still needed order", async () => {
    const user = userEvent.setup();
    const gem = {
      ...dashboard.inventoryItems[0]!,
      materialId: "vajrada",
      name: "Vajrada Amethyst Sliver",
      kind: "gem",
      owned: [0, 0, 0, 0],
      needed: [1, 9, 9, 6],
    };
    const fillers = Array.from({ length: 12 }, (_, index) => ({
      ...dashboard.inventoryItems[0]!,
      materialId: `mat-${index + 1}`,
      name: `Material ${index + 1}`,
      owned: [0],
      needed: [10 + index],
    }));
    let state: DashboardViewModel = { ...dashboard, inventoryItems: [gem, ...fillers] };
    let resolveSave!: () => void;
    const pendingSave = new Promise<void>((resolve) => { resolveSave = resolve; });
    const liveClient: Api = {
      ...client,
      getBootstrap: async () => state,
      send: async <T,>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown) => {
        sent.push({ method, path, ...(body === undefined ? {} : { body }) });
        if (method === "PUT" && path === "/api/inventory/vajrada") {
          await pendingSave;
          const amounts = (body as { amounts: number[] }).amounts;
          state = {
            ...state,
            inventoryItems: state.inventoryItems.map((entry) => (
              entry.materialId === "vajrada" ? { ...entry, owned: amounts, needed: [0, 0, 0, 0] } : entry
            )),
          };
        }
        return {} as T;
      },
    };

    render(<App initialData={state} client={liveClient} />);
    await user.click(within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", { name: "Inventory" }));

    const fields = screen.getAllByLabelText(/Vajrada Amethyst Sliver tier \d owned/);
    expect(fields.map(input => input.getAttribute("aria-label")))
      .toEqual([4, 3, 2, 1].map(tier => `Vajrada Amethyst Sliver tier ${tier} owned`));
    const tier4 = fields[0]!;
    const tier3 = fields[1]!;

    await user.click(tier4);
    await user.keyboard("99{Tab}");
    expect(tier3).toHaveFocus();
    expect(sent).toContainEqual({ method: "PUT", path: "/api/inventory/vajrada", body: { amounts: [0, 0, 0, 99] } });
    await user.keyboard("45");
    expect(tier3).toHaveValue("45");

    resolveSave();
    await waitFor(() => expect(screen.getByText(/Vajrada Amethyst Sliver inventory saved/)).toBeInTheDocument());

    // After server refresh drops Still needed to 0, Tier 3 keeps focus and its typed value.
    expect(tier3).toHaveFocus();
    expect(tier3).toHaveValue("45");
    expect(tier4).toHaveValue("99");
  });

  it("previews Enka and applies only explicitly selected showcase progress", async () => {
    const user = userEvent.setup();
    const enkaClient: Api = { ...client, send: async <T,>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown) => {
      sent.push({ method, path, ...(body === undefined ? {} : { body }) });
      if (path.endsWith("/preview")) return { previewId: "preview-1", showcaseOpen: true, characters: [{ characterId: shenhe.characterId, planId: shenhe.id, name: "Shenhe", level: 90, ascension: 6, talents: [9, 9, 9] }], reviewBlockedCharacterIds: [] } as T;
      return {} as T;
    } };
    render(<App initialData={dashboard} client={enkaClient} />);
    await user.click(within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", { name: "Planner" }));
    await user.click(screen.getByRole("button", { name: "Import Enka UID" }));
    await user.type(screen.getByLabelText("Public showcase UID"), "800000001");
    await user.click(screen.getByRole("button", { name: "Preview showcase" }));
    await user.click(await screen.findByRole("checkbox", { name: /Shenhe/ }));
    await user.click(screen.getByRole("button", { name: "Apply selected" }));
    expect(sent).toContainEqual({ method: "POST", path: "/api/import/enka/apply", body: { previewId: "preview-1", selectedPlanIds: ["shenhe"], selectedCharacterIds: [] } });
  });

  it("shows prerelease warnings and fail-closed WL10 guidance", () => {
    const prerelease = { ...shenhe, releaseState: "prerelease" as const, version: "7.1.50", source: { ...source, channel: "prerelease" as const, placeholder: true } };
    render(<App initialData={{ ...dashboard, settings: { ...dashboard.settings, worldLevel: 10 }, queue: [prerelease] }} client={client} />);
    expect(screen.getByText(/World Level 10 rates not configured/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    const preview = screen.getByRole("button", { name: "Prerelease · v7.1.50 for Shenhe" });
    expect(preview).toHaveTextContent("Prerelease · v7.1.50");
    fireEvent.click(preview);
    expect(preview).toHaveAccessibleDescription("Materials and estimates may change before release.");
  });

  it("presents unverified requirement blockers without exposing provider IDs", () => {
    const unverified = { ...shenhe, estimate: { ...shenhe.estimate, blockers: ["missing-canonical-requirements: character 10000063"] } };
    render(<App initialData={{ ...dashboard, queue: [unverified] }} client={client} />);

    expect(screen.getByText("Planner has no validated material costs for this character yet.")).toBeInTheDocument();
    expect(screen.queryByText(/10000063/)).not.toBeInTheDocument();
  });

  it("closes keyboard-safe dialogs with Escape and restores focus", async () => {
    const user = userEvent.setup(); render(<App initialData={dashboard} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    const trigger = screen.getByRole("button", { name: "Add character" }); await user.click(trigger);
    expect(screen.getByRole("dialog", { name: "Add character" })).toBeInTheDocument();
    expect(screen.getByRole("main", { hidden: true })).toHaveAttribute("inert");
    await user.keyboard("{Escape}"); expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(trigger).toHaveFocus();
  });

  it("keeps the closed mobile navigation out of the accessibility tree", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: true,
      media: "(max-width: 1100px)",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    render(<App initialData={dashboard} client={client} />);

    const sidebar = document.querySelector(".sidebar");
    expect(sidebar).toHaveAttribute("inert");
    expect(sidebar).toHaveAttribute("aria-hidden", "true");

    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    expect(sidebar).not.toHaveAttribute("inert");
    expect(sidebar).not.toHaveAttribute("aria-hidden");
    const close = screen.getByRole("button", { name: "Close navigation" });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("link", { name: "Account settings" })).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(sidebar).toHaveAttribute("inert");
    expect(screen.getByRole("button", { name: "Open navigation" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    await user.tab();
    expect(screen.getByRole("link", { name: "Resin Runway home" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(sidebar).toHaveAttribute("inert");
    expect(screen.getByRole("button", { name: "Open navigation" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Resin Runway home" })).toHaveAttribute("href", "/");
  });

  it("traps keyboard focus inside the progress dialog", async () => {
    const user = userEvent.setup(); render(<App initialData={dashboard} client={client} />);
    fireEvent.click(screen.getByRole("link", { name: "Planner" }));
    await user.click(screen.getAllByRole("button", { name: "Edit plan" })[0]!);
    const close = screen.getByRole("button", { name: "Close dialog" });
    expect(close).toHaveFocus();
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(screen.getByRole("button", { name: "Save progress and target" })).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
  });
});
describe("plan lifecycle", () => {
  it("shows synchronized prerelease characters without passive discovery calls or creating plans", async () => {
    const user = userEvent.setup();
    const passiveCalls: string[] = [];
    const catalog: Api = {
      ...client,
      get: async <T,>() => ["Danica", "Anastasya"].map((name, i) => ({
        id: String(i), name, releaseState: "prerelease", version: "7.2.54", releaseVersion: null, assetUrl: null, source,
      })) as T,
      send: async <T,>(_method: string, path: string) => {
        passiveCalls.push(path);
        return { changed: false } as T;
      },
    };
    render(<App client={catalog} initialData={{ ...dashboard, queue: [] }} />);
    await user.click(screen.getByRole("link", { name: "Characters" }));
    expect(await screen.findByRole("heading", { name: "Danica" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Anastasya" })).toBeInTheDocument();
    expect(screen.getAllByText(/Prerelease · v7/)).toHaveLength(2);
    expect(passiveCalls).toEqual([]);
    expect(screen.queryByRole("button", { name: /Edit plan|Add character|Import|Archive/ })).not.toBeInTheDocument();
  });

  it("empties the remaining daily Resin with one click and can undo without losing checked runs", async () => {
    const user = userEvent.setup();
    const today = { ...dashboard.today, spent: 140, tasks: [{
      planId: shenhe.id, id: "books", sourceId: "prosperity", materialId: "prosperity", materialName: "Teachings of Prosperity",
      kind: "mastery" as const, imageUrl: null, day: dashboard.today.day, checked: true, resin: 140, discounts: 0, runs: 7,
    }] };
    const initial = { ...dashboard, today };
    const send = vi.fn().mockResolvedValueOnce({ ...initial, today: { ...today, resinEmpty: true }, revision: 2 })
      .mockResolvedValueOnce({ ...initial, revision: 3 });
    render(<App client={{ ...client, send }} initialData={initial} />);
    const resin = screen.getByRole("progressbar", { name: "Resin left today" });
    expect(resin).toHaveAttribute("value", "40");
    await user.click(screen.getByRole("button", { name: "Empty Resin" }));
    expect(send).toHaveBeenLastCalledWith("PUT", "/api/daily-resin", { day: today.day, revision: 1, empty: true });
    expect(resin).toHaveAttribute("value", "0");
    expect(resin).toHaveAttribute("max", "180");
    expect(screen.getByRole("checkbox", { name: /Done today/ })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Undo Empty Resin" }));
    expect(send).toHaveBeenLastCalledWith("PUT", "/api/daily-resin", { day: today.day, revision: 2, empty: false });
    expect(resin).toHaveAttribute("value", "40");
  });

  it("keeps checking runs separate from manual completion and previews estimated deficits", async () => {
    const user = userEvent.setup();
    const task = { planId: shenhe.id, id: "books", sourceId: "prosperity", materialId: "prosperity", materialName: "Teachings of Prosperity",
      kind: "mastery" as const, imageUrl: null, day: dashboard.today.day, checked: false, resin: 40, discounts: 0, runs: 2 };
    render(<App client={client} initialData={{ ...dashboard, today: { ...dashboard.today, tasks: [task] } }} />);
    expect(screen.getByText(/2 runs/)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Done today · Shenhe/ }));
    expect(sent.at(-1)).toMatchObject({ path: "/api/daily-tasks", body: { checked: true, id: task.id, day: task.day } });
    await user.click(screen.getByRole("button", { name: "Mark plan as done" }));
    await user.type(screen.getByRole("searchbox"), "Zhong");
    await user.click(screen.getByRole("radio", { name: "Zhongli" }));
    expect(screen.getByText(/Still estimated · 3,020/)).toBeInTheDocument();
    expect(screen.getByText(/Inventory stays unchanged/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm done" }));
    expect(sent.at(-1)).toMatchObject({ path: "/api/character-plans/actions", body: { action: "complete", ids: [zhongli.id] } });
  });

  it("reviews all pages, excludes Wishlist and blockers and submits only explicitly selected ready plans", async () => {
    const user = userEvent.setup();
    const queue = Array.from({ length: 12 }, (_, i) => ({ ...shenhe, id: String(i), name: `Plan ${i}`,
      ready: i === 0 || i === 11, estimate: { ...shenhe.estimate, expectedResin: 0 } }));
    const inactivePlans = Array.from({ length: 121 }, (_, i) => ({ ...shenhe, id: `wish${i}`, status: "wishlist" as const }));
    render(<App client={client} initialData={{ ...dashboard, queue, inactivePlans }} />);
    await user.click(screen.getByRole("link", { name: "Planner" }));
    await user.type(screen.getByRole("searchbox"), "Plan 0");
    await user.click(screen.getByRole("button", { name: "Mark ready plans as done (2)" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    await user.click(screen.getByRole("checkbox", { name: "Plan 0" }));
    await user.click(screen.getByRole("button", { name: "Mark 1 as done" }));
    expect(sent.at(-1)).toMatchObject({ body: { action: "complete-ready", ids: ["11"], revision: 1 } });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(sent.at(-1)).toMatchObject({ body: { action: "undo", ids: ["11"] } });
  });

  it("slides Planner status tab content left or right based on tab direction", async () => {
    const user = userEvent.setup();
    render(<App client={client} initialData={dashboard} />);
    await user.click(screen.getByRole("link", { name: "Planner" }));
    const tabs = screen.getByRole("group", { name: "Plan views" });

    await user.click(within(tabs).getByRole("button", { name: /Done/ }));
    expect(document.querySelector(".status-tab-panel")).toHaveAttribute("data-slide", "from-right");

    await user.click(within(tabs).getByRole("button", { name: /Queued/ }));
    expect(document.querySelector(".status-tab-panel")).toHaveAttribute("data-slide", "from-left");
  });

  it("renders a full app shell skeleton while initial bootstrap is loading", async () => {
    let resolveBootstrap!: (value: DashboardViewModel) => void;
    const pendingBootstrap = new Promise<DashboardViewModel>((resolve) => {
      resolveBootstrap = resolve;
    });
    render(<App client={{ ...client, getBootstrap: () => pendingBootstrap }} />);
    expect(screen.getByRole("main", { name: "Resin Runway" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent(/Loading your runway/);
    expect(screen.queryByRole("link", { name: "Resin Runway home" })).not.toBeInTheDocument();

    resolveBootstrap(dashboard);
    expect(await screen.findByRole("heading", { name: "Today’s farming" })).toBeInTheDocument();
  });

  it("explains outstanding outside-Resin materials once beside each affected category", async () => {
    const user = userEvent.setup();
    const enemyDrop = { materialId: "chimeric-core", name: "Chimeric Core", kind: "enemy-drop", imageUrl: null, owned: [0, 0, 0], needed: [30, 74, 98], source };
    const shard = { ...enemyDrop, materialId: "shard", name: "Snowborn Heartshard" };
    const covered = { ...enemyDrop, materialId: "covered", name: "Ethereal Glimmershard" };
    const specialty = { materialId: "fairy-wormwood", name: "Fairy Wormwood", kind: "local-specialty", imageUrl: null, owned: [0], needed: [168], source };
    const bossDrop = { materialId: "113095", name: "Material #113095", kind: "weekly-drop", imageUrl: null, owned: [0], needed: [12], source };
    const plan: ApiQueueItem = {
      ...shenhe,
      name: "Anastasya",
      estimate: {
        ...shenhe.estimate,
        blockers: [
          "boss-schedule-pending: weeklyBoss 113095",
          "Obtain 202 chimeric-core outside resin farming",
          "Obtain 23 shard outside resin farming",
          "Obtain 168 fairy-wormwood outside resin farming",
        ],
        allocationRequired: { shard: [23, 27, 41], covered: [15, 23, 27] },
        allocationMissing: {
          shard: [0, 0, 23],
          "113095": [12],
          "chimeric-core": [30, 74, 98],
          "fairy-wormwood": [168],
        },
      },
    };
    render(<App client={client} initialData={{ ...dashboard, queue: [plan], inventoryItems: [enemyDrop, shard, covered, specialty, bossDrop] }} />);
    await user.click(screen.getByRole("link", { name: "Planner" }));
    await user.click(screen.getByRole("button", { name: "Details for Anastasya" }));

    const materials = screen.getByRole("region", { name: "Required materials" });
    expect(within(materials).queryByText("Outside Resin")).not.toBeInTheDocument();
    expect(within(materials).getAllByRole("button", { name: /Outside Resin/ })).toHaveLength(2);
    const drops = within(within(materials).getByRole("region", { name: "Enemy Drop" }));
    const info = drops.getByRole("button", { name: "Outside Resin for Enemy Drop" });
    expect(drops.getByRole("heading", { name: "Enemy Drop" }).nextElementSibling).toBe(info);
    expect(drops.getByText("In Progress")).toBeVisible();
    expect(drops.getByText("Done")).toBeVisible();
    await user.hover(info);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Collect Chimeric Core and Snowborn Heartshard without spending Resin.");
    expect(screen.getByRole("tooltip")).not.toHaveTextContent("Ethereal Glimmershard");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    const local = within(materials).getByRole("button", { name: "Outside Resin for Local Specialty" });
    await user.click(local);
    expect(local).toHaveAccessibleDescription(/Collect Fairy Wormwood without spending Resin/);
    await user.click(local);
    expect(screen.queryByRole("tooltip")).toBeNull();
    await user.tab({ shift: true });
    expect(info).toHaveFocus();
    expect(info).toHaveAccessibleDescription(/Snowborn Heartshard/);
    expect(screen.queryByText(/Obtain 202 Chimeric Core outside Resin activities/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Obtain 168 Fairy Wormwood outside Resin activities/)).not.toBeInTheDocument();
  });
});

describe("Settings", () => {
  const settingsAccount = { ...dashboard, user: { ...dashboard.user, role: "user" as const } };
  const lineAccount = { ...settingsAccount, user: { ...settingsAccount.user, provider: "LINE" as const } };
  const notifications = { configured: true, friend: true, enabled: false, time: "08:00", last: null, nextAt: null };

  it("keeps the sample, its counters, and Empty Resin separate from today's data and LINE", async () => {
    const user = userEvent.setup();
    const get = vi.fn().mockResolvedValue({ ...notifications, configured: false, friend: false });
    const send = vi.fn();
    render(<App initialData={{ ...settingsAccount, queue: [] }} client={{ ...client, get, send }} />, "/settings");
    expect(await screen.findByRole("switch", { name: "Daily Morning Brief" })).toBeDisabled();
    const preview = within(screen.getByRole("complementary", { name: "LINE message preview" }));
    expect(preview.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
    expect(preview.getByText("No active plans")).toBeVisible();
    expect(preview.getByRole("link", { name: "Browse characters" })).toHaveAttribute("href", "/characters");
    await user.click(preview.getByRole("button", { name: "Sample" }));
    expect(preview.getByRole("button", { name: "Reset sample" })).toBeDisabled();
    expect(preview.getByText("140")).toBeVisible();
    expect(preview.queryByRole("link")).toBeNull();
    await user.click(preview.getByText("Mora"));
    expect(preview.getByText("80")).toBeVisible();
    expect(preview.getByText(/all of today’s tasks are checked off/i)).toBeVisible();
    await user.click(preview.getByRole("button", { name: /Undo task · Mora/ }));
    expect(preview.getByText("140")).toBeVisible();
    await user.click(preview.getByRole("button", { name: "Empty Resin" }));
    expect(preview.queryByText("Mora")).toBeNull();
    expect(preview.getByText("Hero’s Wit")).toBeVisible();
    await user.click(preview.getByRole("button", { name: "Restore Resin" }));
    expect(preview.getByText("Mora")).toBeVisible();
    await user.click(preview.getByRole("button", { name: "Reset sample" }));
    expect(preview.getByRole("button", { name: "Reset sample" })).toBeDisabled();
    await user.click(preview.getByRole("button", { name: "Today" }));
    expect(preview.getByText("No active plans")).toBeVisible();
    expect(preview.getByText("180")).toBeVisible();
    expect(preview.queryByRole("link", { name: "Mark plan as done" })).toBeNull();
    expect(get).toHaveBeenCalledExactlyOnceWith("/api/account/notifications");
    expect(send).not.toHaveBeenCalled();
  });

  it("expands a busy preview, resets trial checks and keeps completion behind the real review", async () => {
    const user = userEvent.setup();
    const get = vi.fn().mockResolvedValue(notifications);
    const send = vi.fn();
    const tasks = Array.from({ length: 6 }, (_, i) => ({
      id: String(i), day: dashboard.today.day, planId: i < 2 ? shenhe.id : zhongli.id, kind: "mastery" as const,
      materialId: "mora", materialName: "Item " + i, imageUrl: null, sourceId: "domain", runs: 1,
      resin: 20, discounts: 0, checked: false,
    }));
    const data = { ...lineAccount, today: { ...dashboard.today, tasks } };
    render(<App initialData={data} client={{ ...client, get, send }} />, "/settings");
    const preview = within(await screen.findByRole("complementary", { name: "LINE message preview" }));
    expect(preview.queryByText("Zhongli")).toBeNull();
    expect(preview.getByRole("link", { name: "Inventory" })).toHaveAttribute("href", "/inventory");
    expect(preview.getByRole("link", { name: "Open Dashboard" })).toHaveAttribute("href", "/");
    await user.click(preview.getByRole("button", { name: "Show 3 more tasks" }));
    expect(preview.getByText("Zhongli")).toBeVisible();
    expect(preview.getByText("+1 more on Dashboard")).toBeVisible();
    expect(preview.getAllByRole("button", { name: /Mark task done/ })).toHaveLength(5);
    await user.click(preview.getByRole("button", { name: "Show fewer tasks" }));
    await user.click(preview.getByText("Item 1"));
    expect(preview.getByText("160")).toBeVisible();
    expect(preview.getByRole("button", { name: /Undo task · Item 1/ })).toBeVisible();
    expect(tasks[1]?.checked).toBe(false);
    await user.click(preview.getByRole("button", { name: "Empty Resin" }));
    await user.click(preview.getByRole("button", { name: "Restore Resin" }));
    expect(preview.getByRole("button", { name: /Undo task · Item 1/ })).toHaveAccessibleDescription(/1 run.*20 Resin/);
    await user.click(preview.getByRole("button", { name: "Reset" }));
    expect(preview.getByText("180")).toBeVisible();
    await user.click(preview.getByRole("link", { name: "Mark plan as done" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark plan as done" });
    expect(within(dialog).getByRole("button", { name: "Confirm done" })).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
  });

  it("retries a failed load and saves a half-hour time without subscribing", async () => {
    const user = userEvent.setup();
    const get = vi.fn().mockRejectedValueOnce(new Error("Preferences unavailable")).mockResolvedValue(notifications);
    const send = vi.fn().mockResolvedValue({ ...notifications, time: "06:30" });
    render(<App initialData={lineAccount} client={{ ...client, get, send }} />, "/settings");
    expect(await screen.findByRole("alert")).toHaveTextContent("Preferences unavailable");
    expect(screen.getByRole("button", { name: "Download backup" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    const time = await screen.findByRole("combobox", { name: "Send time" });
    await user.click(time);
    await user.type(screen.getByRole("searchbox", { name: "Find time" }), "06:30{Enter}");
    expect(send).toHaveBeenCalledExactlyOnceWith("PUT", "/api/account/notifications", { enabled: false, time: "06:30" });
    expect(time).toHaveTextContent("06:30");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("switch", { name: "Daily Morning Brief" })).toHaveAttribute("aria-checked", "false");
  });

  it("ignores an older focus refresh when the delivery row has just been toggled", async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const get = vi.fn().mockResolvedValueOnce(notifications).mockImplementationOnce(() =>
      new Promise((resolve) => { release = () => resolve(notifications); }));
    const send = vi.fn().mockResolvedValue({ ...notifications, enabled: true, nextAt: Date.now() });
    render(<App initialData={lineAccount} client={{ ...client, get, send, getBootstrap: async () => lineAccount }} />, "/settings");
    const toggle = await screen.findByRole("switch", { name: "Daily Morning Brief" });
    fireEvent.focus(window);
    await user.click(screen.getByText("Daily Morning Brief"));
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await act(async () => release());
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("searches zones by city, keeps a saved alias and submits the forecast independently of delivery", async () => {
    const user = userEvent.setup();
    const get = vi.fn().mockResolvedValue(notifications);
    const send = vi.fn().mockResolvedValue({});
    const settings = { ...lineAccount.settings, serverTimeZone: "US/Pacific", enkaUid: "123456789" };
    const data = { ...lineAccount, settings };
    render(<App initialData={data} client={{ ...client, get, send, getBootstrap: async () => data }} />, "/settings");
    const form = within(screen.getByRole("form", { name: "Forecast configuration" }));
    expect(form.getByRole("combobox", { name: "Server timezone" })).toHaveTextContent("US/Pacific");
    await user.click(form.getByRole("combobox", { name: "Display timezone" }));
    await user.type(screen.getByRole("searchbox", { name: "Find a city or timezone" }), "new york{Enter}");
    expect(form.getByRole("combobox", { name: "Display timezone" })).toHaveTextContent("America/New_York");
    expect(send).not.toHaveBeenCalled();
    await user.click(form.getByRole("button", { name: "Save settings" }));
    expect(send).toHaveBeenCalledExactlyOnceWith("PATCH", "/api/settings", { ...settings, displayTimeZone: "America/New_York" });
  });
});

it("keeps Master data out of a regular account and saves explicit LINE opt-in", async () => {
  const user = userEvent.setup();
  const state = { configured: true, friend: true, enabled: false, time: "08:00", nextAt: null, last: null };
  const get = vi.fn().mockResolvedValue(state);
  const send = vi.fn().mockResolvedValue({ ...state, enabled: true, nextAt: Date.now() });
  render(<App initialData={{ ...dashboard, user: { ...dashboard.user, role: "user", provider: "LINE" } }}
    client={{ ...client, get, send }} />, "/settings");
  const toggle = await screen.findByRole("switch", { name: "Daily Morning Brief" });
  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(get).not.toHaveBeenCalledWith("/api/master-sync/runs");
  expect(screen.queryByText("Master data")).not.toBeInTheDocument();
  await user.click(toggle);
  expect(send).toHaveBeenCalledWith("PUT", "/api/account/notifications", { enabled: true, time: "08:00" });
  expect(await screen.findByText(/Next message/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Restore from file" })).toBeEnabled();
});

it("connects directly to the messaging bot and unlocks opt-in only after a follow", async () => {
  const user = userEvent.setup();
  const state = { configured: true, friend: false, enabled: false, time: "08:00" };
  const get = vi.fn().mockResolvedValue(state);
  const bot = { displayName: "P.A.I.M.O.N.", basicId: "@testbot" };
  const send = vi.fn().mockResolvedValueOnce({ ...bot, webhook: "off" })
    .mockResolvedValueOnce({ ...bot, webhook: "active" });
  render(<App initialData={{ ...dashboard, user: { ...dashboard.user, role: "user", provider: "LINE" } }}
    client={{ ...client, get, send }} />, "/settings");
  const connect = await screen.findByRole("button", { name: "Connect Official Account" });
  const toggle = screen.getByRole("switch", { name: "Daily Morning Brief" });
  expect(send).not.toHaveBeenCalled();
  await user.click(connect);
  expect(send).toHaveBeenCalledWith("POST", "/api/account/notifications", { action: "connect" });
  expect(await screen.findByText(/turn on Use webhook/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Check again" }));
  expect(await screen.findByRole("link", { name: "Add P.A.I.M.O.N. (@testbot)" }))
    .toHaveAttribute("href", "https://line.me/R/ti/p/%40testbot");
  expect(toggle).toBeDisabled();
  get.mockResolvedValue({ ...state, friend: true });
  await user.click(screen.getByRole("button", { name: "Check again" }));
  expect(await screen.findByText("Official Account connected")).toBeVisible();
  expect(toggle).toBeEnabled();
  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(screen.getByRole("button", { name: "Send test notification" })).toBeEnabled();
  expect(send).toHaveBeenCalledTimes(2);
});

it("tests LINE without opting in, shows feedback, and prevents duplicate clicks", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue({ configured: true, friend: true, enabled: false, time: "08:00" });
  let finish!: (result: { message: string }) => void;
  const send = vi.fn().mockResolvedValueOnce({ message: "Profile verified" })
    .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockRejectedValueOnce(new Error("Wait a minute"));
  render(<App initialData={{ ...dashboard, user: { ...dashboard.user, role: "user", provider: "LINE" } }}
    client={{ ...client, get, send }} />, "/settings");
  const check = await screen.findByRole("button", { name: "Test connection" });
  const push = screen.getByRole("button", { name: "Send test notification" });
  expect(send).not.toHaveBeenCalled();
  await user.click(check);
  expect(send).toHaveBeenLastCalledWith("POST", "/api/account/notifications", { action: "test-connection" });
  expect(await screen.findByText("Profile verified")).toBeVisible();
  await user.dblClick(push);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith("POST", "/api/account/notifications", { action: "send-test" });
  expect(push).toBeDisabled();
  expect(check).toBeDisabled();
  expect(screen.getByText("Sending test notification…")).toBeVisible();
  finish({ message: "LINE accepted the request" });
  expect(await screen.findByText("LINE accepted the request")).toBeVisible();
  await user.click(push);
  expect(await screen.findByText("Wait a minute")).toHaveAttribute("role", "alert");
  expect(screen.queryByText("LINE accepted the request")).toBeNull();
  expect(screen.getByRole("switch", { name: "Daily Morning Brief" })).toHaveAttribute("aria-checked", "false");
  expect(screen.getByText("No message scheduled")).toBeVisible();
});

it.each([
  ["DEV", false, false, false],
  ["LINE", false, true, false],
  ["LINE", true, false, true],
] as const)("limits LINE tests for %s (configured %s, friend %s)", async (provider, configured, friend, canCheck) => {
  const get = vi.fn().mockResolvedValue({ configured, friend, enabled: false, time: "08:00" });
  render(<App initialData={{ ...dashboard, user: { ...dashboard.user, role: "user", provider } }}
    client={{ ...client, get }} />, "/settings");
  const check = await screen.findByRole("button", { name: "Test connection" });
  expect(check).toHaveProperty("disabled", !canCheck);
  expect(screen.getByRole("button", { name: "Send test notification" })).toBeDisabled();
});

it("reviews a backup for the signed-in account before any replacement", async () => {
  const current = { plans: 2, weapons: 1, inventory: 6, checks: 0, imports: 0 };
  const review = { accountId: "dest", revision: 5, digest: "hash", current, incoming: { ...current, plans: 4 } };
  const send = vi.fn().mockResolvedValueOnce(review).mockRejectedValueOnce(new Error("Review the backup again."));
  const get = vi.fn().mockResolvedValue({ enabled: false, configured: false, time: "08:00" });
  const modal = HTMLDialogElement.prototype;
  const original = Object.getOwnPropertyDescriptor(modal, "showModal");
  modal.showModal = function () { this.open = true; };
  try {
    const { container } = render(<App
      initialData={{ ...dashboard, user: { id: "dest", displayName: "Destination", provider: "LINE", role: "user" } }}
      client={{ ...client, get, send }} />, "/settings");
    const user = userEvent.setup();
    await user.upload(container.querySelector<HTMLInputElement>("input[type=file]")!,
      new File(['{"version":1}'], "backup.json", { type: "application/json" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Review backup" }));
    expect(dialog.getByText("Destination")).toBeVisible();
    expect(dialog.getByRole("button", { name: "Download backup" })).toBeEnabled();
    expect(send).toHaveBeenCalledExactlyOnceWith("POST", "/api/account/restore/preview", { file: { version: 1 } });
    await user.click(dialog.getByRole("button", { name: "Replace game data" }));
    expect(send).toHaveBeenLastCalledWith("POST", "/api/account/restore", {
      file: { version: 1 }, confirmation: { replace: true, accountId: "dest", digest: "hash", revision: 5 },
    });
    expect(await dialog.findByRole("alert")).toHaveTextContent("Review the backup again.");
  } finally {
    if (original) Object.defineProperty(modal, "showModal", original);
    else Reflect.deleteProperty(modal, "showModal");
  }
});
