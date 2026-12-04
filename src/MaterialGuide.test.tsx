import { renderRoute as render } from "./test/render-route";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "./App";
import { CharactersPage } from "./PlanViews";
import type { CatalogCharacter } from "./presentation";
import type { PlanStatus } from "./shared/api";
import type { CharacterMaterialGuide } from "./shared/material-guide";

const character: CatalogCharacter = {
  id: "10000991", name: "Anastasya", version: "7.2.54", releaseState: "prerelease", releaseVersion: null, assetUrl: "/portrait.webp",
  source: { provider: "lunaris", channel: "prerelease", version: "7.2.54", sourceUrl: "https://api.lunaris.moe", fetchedAt: null,
    etag: null, lastModified: null, verification: null, placeholder: true },
};
const guide: CharacterMaterialGuide = {
  characterId: character.id, name: character.name, state: "prerelease", version: "7.2.54", element: "Cryo", weapon: "Bow", rarity: 5,
  artUrl: "/splash.webp", portraitUrl: "/portrait.webp", status: "preview", note: null, sourceUrl: "https://api.lunaris.moe",
  ascension: [{ id: "1", name: "Shivada Jade Sliver", quantity: 1, imageUrl: "/sliver.png", rarity: 2 }],
  talents: [{ id: "2", name: "Test Book", quantity: 63, imageUrl: null, rarity: 3 }],
  common: [{ id: "3", name: "Mora", quantity: 7_049_900, imageUrl: "/mora.png", rarity: 3 }],
};
const path = (id: string) => `/api/catalog/characters/${id}/material-guide`;
const planActions = { planStatuses: new Map<string, PlanStatus>(), adding: false, onAdd: async () => {} };
afterEach(cleanup);

describe("read-only character guide", () => {
  it("resolves a direct Traveler link by full ID and replaces it on Escape", async () => {
    const id = "10000005_CRYO";
    const get = vi.fn().mockResolvedValueOnce([{ ...character, id, name: "Traveler" }])
      .mockResolvedValueOnce({ ...guide, characterId: id, name: "Traveler" });
    const { router } = render(<CharactersPage client={{ get } as unknown as Api} {...planActions} />, `/characters/${id}`);
    await screen.findByText("Shivada Jade Sliver");
    expect(get).toHaveBeenCalledWith(path(id));
    await userEvent.keyboard("{Escape}");
    expect(router.state.location.pathname).toBe("/characters");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("reuses catalog splash art while the guide loads and removes the skeleton on load or error", async () => {
    const get = vi.fn().mockResolvedValueOnce([{ ...character, artUrl: guide.artUrl, element: guide.element }])
      .mockResolvedValueOnce(guide);
    const { container } = render(<CharactersPage client={{ get } as unknown as Api} {...planActions} />, "/characters");
    const openGuide = await screen.findByRole("link", { name: "View Anastasya material guide" });
    const card = container.querySelector(".catalog-splash")!;
    expect(card.querySelector("img")).toHaveAttribute("src", guide.artUrl);
    expect(card.querySelector(".rr-sk")).toBeInTheDocument();
    fireEvent.load(card.querySelector("img")!);
    expect(card.querySelector(".rr-sk")).toBeNull();

    fireEvent.click(openGuide);
    const banner = container.querySelector(".mg-character-art")!;
    expect(banner.querySelector("img")).toHaveAttribute("src", guide.artUrl);
    expect(banner.querySelector(".rr-sk")).toBeInTheDocument();
    await screen.findByText("Shivada Jade Sliver");
    fireEvent.error(banner.querySelector("img")!);
    expect(banner).toBeEmptyDOMElement();
  });

  it("opens from a focused card, groups named materials with exact quantities, and returns to the same search and focus", async () => {
    const user = userEvent.setup(), get = vi.fn((p: string) => Promise.resolve(p === path(character.id) ? guide : [character]));
    const send = vi.fn(() => Promise.resolve({ changed: false }));
    render(<CharactersPage client={{ get, send } as unknown as Api} {...planActions} />, "/characters");
    await user.type(await screen.findByRole("searchbox", { name: "Search characters" }), "Anast");
    const card = screen.getByRole("link", { name: "View Anastasya material guide" }); card.focus(); await user.keyboard("{Enter}");
    const title = await screen.findByRole("heading", { level: 1, name: "Anastasya" });
    await waitFor(() => expect(title).toHaveFocus());
    const ascension = await screen.findByRole("region", { name: "Ascension" });
    expect(within(ascension).getByText("Shivada Jade Sliver")).toBeVisible();
    expect(within(screen.getByRole("region", { name: "Talents" })).getByText("63")).toBeVisible();
    expect(within(screen.getByRole("region", { name: "EXP & Mora" })).getByText("7,049,900")).toBeVisible();
    expect(screen.getByRole("note")).toHaveTextContent("Prerelease data may change");
    expect(screen.getByText("Bow")).toBeVisible();
    expect(get).toHaveBeenCalledWith(path(character.id));
    expect(send).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("searchbox")).toHaveValue("Anast");
    expect(card).toHaveFocus();
  });

  it("retains collection sorting and loaded infinite-scroll items, and does not show an old response for a different character", async () => {
    const user = userEvent.setup();
    const rows = Array.from({ length: 18 }, (_, i) => ({...character, id: String(10000900 + i), name: "Hero " + String(i).padStart(2,"0")}));
    let resolve!: (data: CharacterMaterialGuide) => void;
    const delayed = new Promise<CharacterMaterialGuide>((r) => { resolve = r; });
    const get = vi.fn((p: string) => p === "/api/catalog/characters" ? Promise.resolve(rows) :
      p === path(rows[15]!.id) ? delayed : Promise.resolve({...guide,characterId:rows[16]!.id,name:rows[16]!.name}));
    render(<CharactersPage client={{ get, send: () => Promise.resolve({changed:false}) } as unknown as Api} {...planActions} />, "/characters");
    const order = await screen.findByRole("combobox", { name: "Order characters by" });
    await user.click(order);
    await user.click(within(screen.getByRole("listbox", { name: "Order characters by" })).getByRole("option", { name: "Name · A to Z" }));
    await user.click(screen.getByRole("button",{name:"Load more characters"}));
    await user.click(screen.getByRole("link",{name:"View Hero 15 material guide"}));
    expect(screen.getByRole("status")).toHaveTextContent("Loading material guide");
    await user.click(screen.getByRole("button",{name:"Back to characters"}));
    expect(screen.getByRole("link",{name:"View Hero 16 material guide"})).toBeVisible();
    expect(order).toHaveAttribute("data-value", "name-asc");
    await user.click(screen.getByRole("link",{name:"View Hero 16 material guide"}));
    await screen.findByText("Shivada Jade Sliver");
    resolve({...guide,characterId:rows[15]!.id,name:rows[15]!.name});
    await waitFor(() => expect(screen.getByRole("heading",{level:1})).toHaveTextContent("Hero 16"));
  });

  it("retries a failed read, handles missing materials explicitly and keeps navigation available", async () => {
    const user=userEvent.setup(), get=vi.fn().mockResolvedValueOnce([character]).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({...guide, status:"unavailable", ascension:[],talents:[],common:[],artUrl:null,rarity:null,note:"No source quantities."});
    render(<CharactersPage client={{get,send:()=>Promise.resolve({changed:false})} as unknown as Api} {...planActions} />, "/characters");
    await user.click(await screen.findByRole("link",{name:"View Anastasya material guide"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load this guide");
    await user.click(screen.getByRole("button",{name:"Retry"}));
    expect(await screen.findByText("Materials are not available yet")).toBeVisible();
    expect(screen.getByText("No source quantities.")).toBeVisible();
    expect(screen.queryByRole("region",{name:"Talents"})).toBeNull();
    await user.click(screen.getByRole("button",{name:"Back to characters"}));
    expect(screen.getByRole("heading",{name:"Character catalog"})).toBeVisible();
  });

  it.each([
    ["preview", "Prerelease quantities and materials may change before release.", "Prerelease quantities and materials may change before release."],
    ["partial", "An item name is still unconfirmed.", "Prerelease data may change before release.An item name is still unconfirmed."],
  ])("keeps the prerelease notice concise for %s materials", async (status, note, displayed) => {
    const get = vi.fn().mockResolvedValueOnce([character]).mockResolvedValueOnce({...guide, status, note});
    render(<CharactersPage client={{get, send: () => Promise.resolve({changed:false})} as unknown as Api} {...planActions} />, "/characters");
    fireEvent.click(await screen.findByRole("link", {name:"View Anastasya material guide"}));
    expect((await screen.findByRole("note")).textContent).toBe(displayed);
  });
});
