import { CraftingBreakdown, MaterialAssetImage, PageHeader } from "./PresentationParts";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, NavigationType, useLocation, useMatches, useNavigate, useNavigationType } from "react-router-dom";
import {
  ArrowRight, Backpack, CalendarBlank, Check,
  Compass, GearSix, House, List, ShieldChevron,
  Sword, UsersThree, WarningCircle, X,
} from "@phosphor-icons/react";

import type { ApiInventoryItem, ApiQueueItem, BootstrapResponse, CatalogResponse, PlanAction, PlanStatus } from "./shared/api";
import { planReviewPath } from "./shared/brief";
import { toLocalAssetUrl } from "./shared/assets";
import { isGenericTravelerId, parseTravelerProfileId } from "./shared/traveler";
import { CollectionRegion } from "./CollectionControls";
import { useCollection, type CollectionFilterOption, type CollectionSortOption } from "./useCollection";

import { catalogCharacters, catalogFilters, catalogSort, compareText, formatNumber, materialKindLabel, materialName, planWeaponChoices, releaseLabel, sourceLabel, sum, type CatalogCharacter } from "./presentation";
import { CharactersPage, Dashboard, Planner, CompletionReview, type CatalogPosition, type PlanControls } from "./PlanViews";
import { isPlainClick, pagePaths, plannerPath, statuses, type PlanView, type Tab } from "./navigation";
import { AccountPanel, LoginPage } from "./AccountPanel";
import { MasterSyncPanel } from "./MasterSyncPanel";
import { gameDayKey } from "./domain/scheduler";
import { Dropdown, type DropdownOption } from "./ui/Dropdown";
import { descendingTierIndices, getMaterialTierMeta, tierOneEquivalent } from "./ui/amount-format";
import { InventoryAmounts } from "./ui/InventoryInput";
import { Tooltip } from "./ui/Tooltip";
import {
  AppShellSkeleton,
  CatalogModalSkeleton,
  EnkaPreviewSkeleton,
  InventoryGridSkeleton,
  RateTableRowsSkeleton,
  Skeleton,
  Spinner,
} from "./ui/Loading";
import { usePresence } from "./ui/motion";


type DialogState = { kind: "review"; mode: "single" | "ready"; plans: readonly ApiQueueItem[]; revision: number } | { kind: "none" } | { kind: "add" } | { kind: "enka" } | { kind: "plan"; plan: ApiQueueItem };
type EnkaPreview = Readonly<{ previewId: string; showcaseOpen: boolean; characters: ReadonlyArray<Readonly<{ characterId: string; planId?: string; name?: string; level: number; ascension: number; talents: readonly [number, number, number] }>>; reviewBlockedCharacterIds: ReadonlyArray<string> }>;
export type DashboardViewModel = BootstrapResponse;
export type Api = {
  getBootstrap(): Promise<BootstrapResponse>;
  get<T = unknown>(path: string): Promise<T>;
  send<T = unknown>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T>;
};

let accountId: string | undefined;
class LoginRequired extends Error {}
const request = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const headers = new Headers(init?.headers);
  if (accountId) headers.set("X-Account", encodeURIComponent(accountId));
  const response = await fetch(path, { ...init, headers, cache:"no-store" });
  if (response.status === 401) {
    if (accountId) window.dispatchEvent(new Event("rr-signed-out"));
    throw new LoginRequired();
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "object" && body.error !== null && "message" in body.error && typeof body.error.message === "string" ? body.error.message : null;
    throw new Error(message ?? `Request failed (${response.status})`);
  }
  return response.json();
};
const api: Api = {
  getBootstrap: async () => {
    const data = await request<BootstrapResponse>("/api/bootstrap");
    if (!accountId && typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel("rr-account");
      channel.postMessage("check");
      channel.close();
    }
    accountId = data.user.id;
    return data;
  },
  get: (path) => request(path),
  send: (method, path, body) => request(path, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }),
};
const nav: ReadonlyArray<readonly [Tab, typeof House]> = [["Dashboard", House], ["Characters", UsersThree], ["Planner", CalendarBlank], ["Inventory", Backpack], ["Domains", Compass], ["Bosses", Sword], ["Settings", GearSix]];
const formValue = (form: FormData, name: string): string => { const value = form.get(name); return typeof value === "string" ? value : ""; };
function Icon({ icon: Component }: { icon: typeof House }) { return <Component size={21} weight="duotone" aria-hidden="true" />; }

function createCharacterPlan(client: Api, characterId: string, wishlist = false) {
  const levelOne = { level: 1, ascension: 0, talents: [1, 1, 1] };
  return client.send<{ state: BootstrapResponse }>("POST", "/api/character-plans", {
    characterId,
    ...(wishlist ? { intentTier: "wishlist", priority: "Later", current: levelOne, target: levelOne } : {}),
  });
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mediaQuery = window.matchMedia(query);
    const handleChange = (event: MediaQueryListEvent): void => setMatches(event.matches);
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [query]);
  return matches;
}

const worldLevelOptions: ReadonlyArray<DropdownOption> = Array.from({ length: 12 }, (_, worldLevel) => {
  const unavailable = worldLevel >= 9;
  return {
    value: String(worldLevel),
    label: `World Level ${worldLevel}`,
    description: unavailable ? "Rates not configured" : "Captured rates available",
    ariaLabel: `World Level ${worldLevel}, ${unavailable ? "rates not configured" : "rates configured"}`,
  };
});

function WorldLevelPicker({ value, saving, onChange }: { value: number; saving: boolean; onChange: (worldLevel: number) => void }) {
  return (
    <div className="world-level-picker">
      <Dropdown
        variant="topbar"
        align="end"
        value={String(value)}
        options={worldLevelOptions}
        ariaLabel={`World Level ${value}`}
        menuAriaLabel="World Level options"
        loading={saving}
        menuMinWidth={254}
        onChange={(next) => onChange(Number(next))}
        renderTriggerContent={() => (
          <span className="world-level-trigger-copy">
            <Compass aria-hidden="true" />
            <span>World Level</span>
            <strong>{value}</strong>
          </span>
        )}
      />
    </div>
  );
}

export function App({ initialData, client = api }: { initialData?: BootstrapResponse; client?: Api }) {
  const [data, setData] = useState<BootstrapResponse | null>(initialData ?? null);
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    if (client !== api) return;
    const clear = () => { setSignedOut(true); setData(null); window.location.reload(); };
    const check = () => { if(accountId) void request("/api/account").catch(()=>{}); };
    const page = (event: PageTransitionEvent) => { if(event.persisted) clear(); };
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("rr-account");
    if(channel) channel.onmessage = event => { if (event.data === "logout") clear(); else check(); };
    window.addEventListener("rr-signed-out",clear);
    window.addEventListener("focus",check);
    window.addEventListener("pageshow",page);
    return () => {
      channel?.close();
      window.removeEventListener("rr-signed-out",clear);
      window.removeEventListener("focus",check);
      window.removeEventListener("pageshow",page);
    };
  },[client]);
  const [loadError, setLoadError] = useState("");
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const match = useMatches()[0]!;
  const status = match.params.status;
  const view = status === undefined ? "queue" : statuses.find((key) => key === status);
  const tab = view && nav.find(([label]) => label === match.id)?.[0];
  // Guides share their originating catalog entry. Keep its position even after visiting another page.
  const catalogKey = match.params.characterId && typeof location.state === "string" ? location.state : location.key;
  const [catalogPositions, setCatalogPositions] = useState<ReadonlyMap<string, CatalogPosition>>(() => new Map());
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [drawer, setDrawer] = useState(false);
  const compactNavigation = useMediaQuery("(max-width: 1100px)");
  const [dialog, setDialog] = useState<DialogState>({ kind: "none" });
  const [lastDialog, setLastDialog] = useState<Exclude<DialogState, { kind: "none" }> | null>(null);
  const [notice, setNotice] = useState("");
  const [clock, setClock] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [undo, setUndo] = useState<readonly string[]>([]);

  const [previous, setPrevious] = useState({ key: location.key, tab });
  const currentEntry = useRef(location.key);
  useLayoutEffect(() => { currentEntry.current = location.key; }, [location.key]);
  // Consume the LINE shortcut once. Back and reload should never reopen the review.
  useEffect(() => {
    if (data && location.pathname + location.search === planReviewPath) {
      void navigate("/", { replace: true, state: "review-plan" });
    }
  }, [data, location.pathname, location.search, navigate]);
  if (previous.key !== location.key) {
    setPrevious({ key: location.key, tab });
    setDrawer(false);
    const review = navigationType === NavigationType.Replace && location.state === "review-plan" && tab === "Dashboard";
    setDialog(review && data?.queue.length
      ? { kind: "review", mode: "single", plans: data.queue, revision: data.revision }
      : { kind: "none" });
    if (review && !data?.queue.length) setNotice("No active plans to mark as done.");
    setLastDialog(null);
    if (previous.tab !== tab) {
      setNotice("");
      setUndo([]);
    }
  } else if (dialog.kind !== "none" && dialog !== lastDialog) {
    setLastDialog(dialog);
  }
  const dialogOpen = dialog.kind !== "none";
  const dialogPresence = usePresence(dialogOpen, 180);
  const activeDialog = dialog.kind !== "none" ? dialog : dialogPresence.mounted ? lastDialog : null;

  const refresh = async (): Promise<void> => { setData(await client.getBootstrap()); };
  const serverZone = data?.settings.serverTimeZone;
  const today = data?.today.day;
  const checkLineUpdates = data?.user.provider === "LINE" && (tab === "Dashboard" || tab === "Settings");
  useEffect(() => {
    const update = (event?: FocusEvent) => {
      const instant = new Date();
      setClock(instant);
      if (serverZone && today && gameDayKey(instant, serverZone, 4) !== today) {
        client.getBootstrap().then(setData).catch(() => setNotice("Could not refresh the game day."));
      } else if (event && checkLineUpdates) {
        // Picking up a LINE reply must not overwrite a newer browser mutation.
        client.getBootstrap().then((next) => setData((current) =>
          current?.user.id === next.user.id && next.revision > current.revision ? next : current,
        )).catch(() => setNotice("Could not refresh your farming tasks."));
      }
    };
    const timer = window.setInterval(update, 30_000);
    window.addEventListener("focus", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, [client, serverZone, today, checkLineUpdates]);
  useEffect(() => { if (initialData) return; client.getBootstrap().then(setData).catch((error: unknown) => error instanceof LoginRequired ? setSignedOut(true) : setLoadError(error instanceof Error ? error.message : "Unable to load your planner")); }, [client, initialData]);
  if (signedOut) return <LoginPage client={client}/>;
  if (loadError) return <main className="state-card" aria-label="Resin Runway"><WarningCircle size={38} /><h1>Planner unavailable</h1><p>{loadError}</p><button onClick={() => window.location.reload()}>Try again</button></main>;
  if (!data) return <AppShellSkeleton />;
  const planStatuses = new Map([...data.queue, ...data.inactivePlans].map((plan) => [plan.characterId, plan.status]));
  const activeNavIndex = nav.findIndex(([label]) => label === tab);
  const pageTransitionsSupported = typeof document.startViewTransition === "function";
  const animate = pageTransitionsSupported && !reducedMotion;
  const mutate = async (operation: () => Promise<unknown>, success: string, key?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setPendingKey(key ?? null);
    setUndo([]);
    try {
      const result = await operation();
      if (result && typeof result === "object" && "revision" in result && "queue" in result) setData(result as BootstrapResponse);
      else await refresh();
      if (currentEntry.current === location.key) setNotice(success);
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That change could not be saved.");
      await refresh().catch(() => undefined);
      return false;
    } finally {
      setBusy(false);
      setPendingKey(null);
    }
  };
  const openPage = (next: Tab, planView: PlanView = "queue", replace = false): void => {
    const path = next === "Planner" ? plannerPath(planView) : pagePaths[next];
    if (next === tab && planView === view && !match.params.characterId) {
      setDrawer(false);
      return;
    }
    // Commit the URL and view together. History traversal must never replay a delayed transition.
    if (animate && tab !== next) {
      document.startViewTransition(() => {
        if (currentEntry.current === location.key) void navigate(path, { replace, flushSync: true });
      });
    } else void navigate(path, { replace });
  };
  const controls: PlanControls = {
    mutate, busy, pendingKey,
    add: () => setDialog({ kind: "add" }),
    import: () => setDialog({ kind: "enka" }),
    edit: (plan) => setDialog({ kind: "plan", plan }),
    inventory: () => openPage("Inventory"),
    navigate: (key) => openPage("Planner", key),
    review: (plan, bulk) => setDialog({
      kind: "review", mode: bulk ? "ready" : "single", revision: data.revision,
      plans: bulk ? data.queue.filter((p) => p.ready) : plan ? [plan] : data.queue,
    }),
    action: async (action, ids, revision = data.revision) => {
      const name = [...data.queue, ...data.inactivePlans].find((p) => p.id === ids[0])?.name;
      const done = `${ids.length === 1 ? name : `${ids.length} plans`} marked as done.`;
      const messages: Record<PlanAction, string> = { start: `${name} is in progress.`, complete: done, "complete-ready": done,
        undo: "Completion undone. Previous progress restored.", reopen: `${name} reopened. Achieved progress kept.` };
      const saved = await mutate(
        () => client.send("POST", "/api/character-plans/actions", { action, ids, revision }),
        messages[action],
        `action:${action}:${ids[0] ?? "all"}`,
      );
      if (currentEntry.current !== location.key) return;
      setDialog({ kind: "none" });
      if (!saved) return;
      if (action === "complete" || action === "complete-ready") setUndo(ids);
      if (action === "reopen" || (action === "undo" && view === "done")) openPage("Planner", "queue", true);
    },
  };
  const shared = { data, client, controls };
  const addCatalogPlan = async (character: CatalogCharacter): Promise<void> => {
    if (planStatuses.has(character.id)) return;
    await mutate(
      async () => (await createCharacterPlan(client, character.id)).state,
      `${character.name} added to the build queue.`,
      `catalog:add:${character.id}`,
    );
  };
  const addingCharacterId = pendingKey?.startsWith("catalog:add:") ? pendingKey.slice("catalog:add:".length) : null;
  const date = (compact: boolean) => new Intl.DateTimeFormat("en-US", { timeZone: data.settings.displayTimeZone,
    weekday: "short", month: compact ? "short" : "long", day: "numeric", ...(compact ? {} : { year: "numeric" }) }).format(clock);
  const savedDialog = async (message: string) => {
    await refresh();
    if (currentEntry.current !== location.key) return;
    if (tab === "Planner" && (dialog.kind === "add" || (dialog.kind === "plan" && dialog.plan.status === "wishlist"))) {
      openPage("Planner", message.includes("Wishlist") ? "wishlist" : "queue", true);
    }
    setDialog({ kind: "none" });
    setUndo([]);
    setNotice(message);
  };
  return <>
  <main className="app-shell" aria-label="Resin Runway" inert={dialogOpen ? true : undefined} aria-hidden={dialogOpen ? true : undefined}>
    <header className="topbar">
      <button className="round-button mobile-nav" aria-label="Open navigation" onClick={() => setDrawer(true)}><List /></button>
      <div className="brand"><img src="/assets/resin-runway-icon.svg#header" width="55" height="55" alt="" /><strong>Resin Runway</strong></div>
      <div className="top-meta">
        <CalendarBlank />
        <span>{date(false)}</span>
        <i />
        <WorldLevelPicker
          key={location.key}
          value={data.settings.worldLevel}
          saving={pendingKey === "world-level"}
          onChange={(worldLevel) => {
            void mutate(() => client.send("PATCH", "/api/settings", { worldLevel }), `World Level ${worldLevel} saved.`, "world-level");
          }}
        />
      </div>
      <span className="compact-date">{date(true)}</span>
    </header>
    <aside className={`sidebar${drawer ? " is-open" : ""}`} inert={compactNavigation && !drawer ? true : undefined} aria-hidden={compactNavigation && !drawer ? true : undefined}>
      <button className="drawer-close" aria-label="Close navigation" onClick={() => setDrawer(false)}><X /></button>
      <nav aria-label="Primary navigation" style={{ "--active-nav-index": activeNavIndex } as CSSProperties}>
        {nav.map(([label, icon]) => <Link key={label} to={pagePaths[label]}
          className={tab === label ? "active" : ""} aria-current={tab === label ? "page" : undefined}
          onClick={(event) => {
            if (!isPlainClick(event)) return;
            event.preventDefault();
            openPage(label);
          }}><Icon icon={icon} />{label}</Link>)}
      </nav>
      <img className="sidebar-compass" src="/assets/resin-runway-mark.webp" alt="" />
    </aside>
    <section className="content" key={tab} aria-label={`${tab ?? "Unknown"} page`} tabIndex={0}>
      <div className={`view-transition${!pageTransitionsSupported || navigationType === NavigationType.Pop ? " view-transition-fallback" : ""}`}>
        {notice && tab !== "Inventory" && tab !== "Settings" && <div className="save-notice" role="status">
          <span>{notice}</span>
          {undo.length > 0 && <button className="text-button" disabled={busy} onClick={() => void controls.action("undo", undo)}>Undo</button>}
          <button className="text-button" aria-label="Dismiss notice" onClick={() => setNotice("")}><X /></button>
        </div>}
        {tab === "Dashboard" && <Dashboard {...shared} />}
        {tab === "Characters" && <CharactersPage key={catalogKey} client={client} planStatuses={planStatuses}
          initialPosition={catalogPositions.get(catalogKey)}
          onOpenGuide={(position) => setCatalogPositions((positions) => new Map(positions).set(catalogKey, position))}
          adding={busy} addingCharacterId={addingCharacterId} onAdd={addCatalogPlan} />}
        {tab === "Planner" && view && <Planner {...shared} view={view} />}
        {tab === "Inventory" && <InventoryPage {...shared} setNotice={setNotice} refresh={refresh} notice={notice} />}
        {(tab === "Domains" || tab === "Bosses") && <RatesPage data={data} kind={tab} />}
        {tab === "Settings" && <SettingsPage {...shared} setNotice={setNotice} refresh={refresh} notice={notice} />}
        {!tab && <div className="paper quiet-day"><div><h1>Page not found</h1>
          <Link to={pagePaths.Dashboard} replace>Go to Dashboard</Link>
        </div></div>}
      </div>
    </section>
  </main>
  {activeDialog && <Dialog
    title={activeDialog.kind === "add" ? "Add character" : activeDialog.kind === "enka" ? "Import Enka showcase"
      : activeDialog.kind === "review" ? (activeDialog.mode === "ready" ? "Review ready plans" : "Mark plan as done") : `Edit ${activeDialog.plan.name}`}
    variant={activeDialog.kind === "plan" ? "wide" : "standard"}
    state={dialogPresence.state}
    onClose={() => setDialog({ kind: "none" })}>
    {activeDialog.kind === "review" && <CompletionReview plans={activeDialog.plans} bulk={activeDialog.mode === "ready"} controls={controls} revision={activeDialog.revision} inventory={data.inventoryItems} />}
    {activeDialog.kind === "add" && <AddPlanForm client={client} planStatuses={planStatuses} onDone={savedDialog} />}
    {activeDialog.kind === "enka" && <EnkaForm client={client} defaultUid={data.settings.enkaUid ?? ""} done={data.inactivePlans.filter((p) => p.status === "done").map((p) => p.id)} onDone={() => savedDialog("Selected showcase progress imported.")} />}
    {activeDialog.kind === "plan" && <PlanForm plan={activeDialog.plan} client={client} onDone={() => savedDialog("Progress and target updated.")} />}
  </Dialog>}
  </>;
}

const printable = (value: unknown, fallback = "—"): string => typeof value === "string" || typeof value === "number" ? String(value) : fallback;
function InventoryPage({ data, client, setNotice, refresh, notice }: { data: BootstrapResponse; client: Api; setNotice: (value: string) => void; refresh: () => Promise<void>; notice: string }) {
  const [pinnedOrderIds, setPinnedOrderIds] = useState<ReadonlyArray<string> | null>(null);
  const sortOptions: ReadonlyArray<CollectionSortOption<ApiInventoryItem>> = [
    { value: "needed-desc", label: "Still needed · Highest", compare: (left, right) => tierOneEquivalent(right.needed) - tierOneEquivalent(left.needed) || compareText(materialName(left), materialName(right)) },
    { value: "needed-asc", label: "Still needed · Lowest", compare: (left, right) => tierOneEquivalent(left.needed) - tierOneEquivalent(right.needed) || compareText(materialName(left), materialName(right)) },
    { value: "name-asc", label: "Material name · A to Z", compare: (left, right) => compareText(materialName(left), materialName(right)) },
    { value: "name-desc", label: "Material name · Z to A", compare: (left, right) => compareText(materialName(right), materialName(left)) },
    { value: "owned-desc", label: "Owned · Highest", compare: (left, right) => sum(right.owned) - sum(left.owned) || compareText(materialName(left), materialName(right)) },
    { value: "owned-asc", label: "Owned · Lowest", compare: (left, right) => sum(left.owned) - sum(right.owned) || compareText(materialName(left), materialName(right)) },
  ];
  const kinds = [...new Set(data.inventoryItems.map((item) => materialKindLabel(item.kind)))].sort(compareText);
  const filterOptions: ReadonlyArray<CollectionFilterOption<ApiInventoryItem>> = kinds.map((label) => ({ value: `kind:${label}`, label, group: "Material type", matches: (item) => materialKindLabel(item.kind) === label }));
  const collection = useCollection(data.inventoryItems, { searchText: (item) => `${materialName(item)} ${materialKindLabel(item.kind)} ${item.kind}`, sortOptions, filterOptions, defaultSort: "needed-desc" });
  const displayedItems = useMemo(() => {
    if (!pinnedOrderIds) return collection.items;
    const byId = new Map(data.inventoryItems.map((entry) => [entry.materialId, entry]));
    const pinned = pinnedOrderIds.map((id) => byId.get(id)).filter((entry): entry is ApiInventoryItem => entry !== undefined);
    return pinned.length > 0 ? pinned : collection.items;
  }, [collection.items, data.inventoryItems, pinnedOrderIds]);
  const save = async (item: ApiInventoryItem, amounts: readonly number[]): Promise<boolean> => {
    try {
      await client.send("PUT", `/api/inventory/${item.materialId}`, { amounts });
      await refresh();
      setNotice(`${item.name} inventory saved.`);
      return true;
    } catch {
      setNotice("Inventory could not be saved.");
      return false;
    }
  };
  return <div className="data-page">
    <PageHeader eyebrow="Shared inventory" title="Materials needed by active plans" />
    <p className="page-note">Need is derived from targets. Owned balances are shared and consumed by queue order with 3:1 upward crafting. EXP balances are entered as points.</p>
    <CollectionRegion label="Inventory" model={collection} surface="inventory" loadingSkeleton={<InventoryGridSkeleton count={4} />}>
      <div className="inventory-grid">{displayedItems.map((item) => {
        const remainingNeed = sum(item.needed);
        const tierCount = Math.max(1, item.owned.length, item.needed.length);
        const isMultiTier = tierCount > 1;
        const tiers = isMultiTier ? descendingTierIndices(tierCount) : [];
        const hasCrafting = isMultiTier && item.crafted?.some((amount) => amount > 0);
        return <article
          key={item.materialId}
          onFocusCapture={() => {
            setPinnedOrderIds((current) => current ?? collection.items.map((entry) => entry.materialId));
          }}
          onBlurCapture={(event) => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            setPinnedOrderIds(null);
          }}
        >
          <MaterialAssetImage src={item.imageUrl} materialId={item.materialId} />
          <div><h2>{materialName(item)}</h2><small>{materialKindLabel(item.kind)}</small></div>
          <InventoryAmounts item={item} onSave={(amounts) => save(item, amounts)} />
          <div className={`need${isMultiTier ? " is-tiered" : ""}${remainingNeed === 0 ? " is-covered" : ""}`}>
            <span>Still needed</span>
            {isMultiTier && remainingNeed > 0 ? (
              <div className="inv-need-tiers" aria-label={`${materialName(item)} still needed by tier`}>
                {tiers.map((index) => {
                  const amount = item.needed[index] ?? 0;
                  if (amount <= 0) return null;
                  const tier = getMaterialTierMeta(item.kind, index);
                  return (
                    <span className="inv-need-chip" key={index} title={`${formatNumber(amount)} ${tier.title}`}>
                      <i className={`inv-rarity-dot grade-${tier.rarity}`} aria-hidden="true" />
                      <b>{formatNumber(amount)}</b>
                      <em>{tier.short}</em>
                    </span>
                  );
                })}
              </div>
            ) : (
              <strong>{formatNumber(remainingNeed)}{(item.kind === "experience" || item.kind === "weapon-xp") && " XP"}</strong>
            )}
            {hasCrafting && (
              <Tooltip
                label={`3:1 crafting details for ${materialName(item)}`}
                heading="3:1 Alchemy crafting"
                content={<CraftingBreakdown
                  rows={tiers.map((index) => ({
                    grade: getMaterialTierMeta(item.kind, index).label,
                    crafted: item.crafted?.[index] ?? 0,
                    needed: item.needed[index] ?? 0,
                  })).filter((row) => row.crafted || row.needed)}
                  tierOneNeeded={tierOneEquivalent(item.needed)}
                />}
                triggerClassName="inv-craft-tag"
              >
                3:1 craft
              </Tooltip>
            )}
          </div>
        </article>;
      })}</div>
    </CollectionRegion>
    <p className="notice" aria-live="polite">{notice}</p>
  </div>;
}
function RatesPage({ data, kind }: { data: BootstrapResponse; kind: "Domains" | "Bosses" }) {
  const families = kind === "Domains" ? new Set(["domainMastery", "domainForgery"]) : new Set(["eliteBoss", "weeklyBoss"]);
  const rows = data.capturedRates.flatMap((set) => set.rows.filter((row) => families.has(row.family)).map((row) => ({ set, row, value: JSON.parse(row.payload) as Record<string, unknown> })));
  const label = `${kind} rate table`;
  type RateRow = (typeof rows)[number];
  const activityLabel = (family: string): string => family === "domainMastery" ? "Mastery" : family === "domainForgery" ? "Forgery" : family === "eliteBoss" ? "Elite boss" : "Weekly boss";
  const rateMean = (row: RateRow): number => {
    const grades = Array.isArray(row.value.grades) ? row.value.grades as Array<Record<string, unknown>> : [];
    if (grades.length > 0) return Number(grades[0]?.mean ?? 0);
    const boss = typeof row.value.bossMaterial === "object" && row.value.bossMaterial ? row.value.bossMaterial as Record<string, unknown> : null;
    const weekly = typeof row.value.weeklyMaterial === "object" && row.value.weeklyMaterial ? row.value.weeklyMaterial as Record<string, unknown> : null;
    return Number(boss?.mean ?? weekly?.mean ?? 0);
  };
  const sortOptions: ReadonlyArray<CollectionSortOption<RateRow>> = [
    { value: "captured", label: "Captured order", compare: () => 0 },
    { value: "activity-asc", label: "Activity · A to Z", compare: (left, right) => compareText(activityLabel(left.row.family), activityLabel(right.row.family)) },
    { value: "tier-asc", label: "Tier · Lowest", compare: (left, right) => Number(left.row.key) - Number(right.row.key) },
    { value: "tier-desc", label: "Tier · Highest", compare: (left, right) => Number(right.row.key) - Number(left.row.key) },
    { value: "runs-desc", label: "Sample runs · Highest", compare: (left, right) => Number(right.value.sampleRuns ?? 0) - Number(left.value.sampleRuns ?? 0) },
    { value: "yield-desc", label: "Captured mean · Highest", compare: (left, right) => rateMean(right) - rateMean(left) },
    { value: "resin-asc", label: "Resin cost · Lowest", compare: (left, right) => Number(left.value.resinCost ?? left.value.standardResinCost ?? 0) - Number(right.value.resinCost ?? right.value.standardResinCost ?? 0) },
  ];
  const filterOptions: ReadonlyArray<CollectionFilterOption<RateRow>> = [...families].map((family) => ({ value: `activity:${family}`, label: activityLabel(family), group: "Activity", matches: (item) => item.row.family === family }));
  const collection = useCollection(rows, { searchText: ({ set, row, value }) => `${activityLabel(row.family)} ${row.key} ${set.source} ${JSON.stringify(value)}`, sortOptions, filterOptions, defaultSort: "captured" });
  return <div className="data-page">
    <PageHeader eyebrow="Immutable captured data" title={`${kind} rate tables`} />
    <div className="provenance"><ShieldChevron /><div><strong>{data.capturedRates[0]?.source ?? "Capture source unavailable"}</strong><span>Artifacts and Domain of Blessing excluded. Bounds are observed-yield bounds, not confidence intervals.</span></div></div>
    <CollectionRegion label={label} model={collection} surface="rates" bodyClassName="rate-table-wrap" loadingSkeleton={<RateTableRowsSkeleton count={4} columns={6} />}><table><thead><tr><th>Activity</th><th>Tier</th><th>Runs sampled</th><th>Resin</th><th>Captured mean</th><th>Observed range</th></tr></thead><tbody>{collection.items.map(({ row, value }) => { const grades = Array.isArray(value.grades) ? value.grades as Array<Record<string, unknown>> : []; const boss = typeof value.bossMaterial === "object" && value.bossMaterial ? value.bossMaterial as Record<string, unknown> : null; const weekly = typeof value.weeklyMaterial === "object" && value.weeklyMaterial ? value.weeklyMaterial as Record<string, unknown> : null; const mean = grades.length ? grades.map((grade) => `T${printable(grade.grade)} ${printable(grade.mean)}`).join(" · ") : boss ? `${printable(boss.mean)} boss · ${printable(value.gemEquivalentMean)} gem eq.` : weekly ? `${printable(weekly.mean)} weekly · ${printable(value.gemEquivalentMean)} gem eq.` : "—"; const range = grades.length ? grades.map((grade) => `${printable(grade.min)}–${printable(grade.max)}`).join(" · ") : boss ? `${printable(boss.min)}–${printable(boss.max)}` : weekly?.min == null ? "unavailable" : `${printable(weekly.min)}–${printable(weekly.max)}`; return <tr key={`${row.family}-${row.key}`}><td>{activityLabel(row.family)}</td><td>{row.family === "eliteBoss" ? `WL ${row.key}` : row.family === "weeklyBoss" ? `AR ${row.key}` : `DL ${row.key}`}</td><td>{printable(value.sampleRuns)}</td><td>{printable(value.resinCost ?? value.standardResinCost)}</td><td>{mean}</td><td>{range}</td></tr>; })}</tbody></table></CollectionRegion>
  </div>;
}

const settingsWorldLevelOptions: ReadonlyArray<DropdownOption> = Array.from({ length: 12 }, (_, level) => ({
  value: String(level),
  label: `${level}${level >= 9 ? " · not configured" : ""}`,
  description: level >= 9 ? "Rates not configured" : "Captured rates available",
}));

const serverRegionOptions: ReadonlyArray<DropdownOption> = ["Asia", "America", "Europe", "TW_HK_MO"].map((region) => ({
  value: region,
  label: region,
}));

function SettingsPage({ data, client, setNotice, refresh, notice }: { data: BootstrapResponse; client: Api; setNotice: (value: string) => void; refresh: () => Promise<void>; notice: string }) {
  const { settings } = data;
  const [saving, setSaving] = useState(false);
  const otherProviders = data.dataStatus.providers.filter((p) => p.provider !== "lunaris");
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const form = new FormData(event.currentTarget);
    const value = (name: string) => formValue(form, name);
    const body = {
      adventureRank: Number(value("adventureRank")), worldLevel: Number(value("worldLevel")),
      serverRegion: value("serverRegion"), serverTimeZone: value("serverTimeZone"), displayTimeZone: value("displayTimeZone"),
      resinPerDay: Number(value("resinPerDay")), resinCap: Number(value("resinCap")),
      weeklyDiscountedClaims: Number(value("weeklyDiscountedClaims")), remainingDiscountedClaims: Number(value("remainingDiscountedClaims")),
      ...(value("enkaUid") ? { enkaUid: value("enkaUid") } : {}),
    };
    try { await client.send("PATCH", "/api/settings", body); await refresh(); setNotice("Settings saved."); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Settings could not be saved."); }
    finally { setSaving(false); }
  };
  return <div className="data-page">
    <PageHeader eyebrow="Account" title="Settings" />
    <AccountPanel data={data} client={client}/>
    {data.user.role === "admin" && <MasterSyncPanel client={client} zone={settings.displayTimeZone} onUpdated={refresh} />}
    <h2 className="settings-subtitle">Forecast configuration</h2>
    <form className="settings-form" onSubmit={(event) => { void save(event); }}>
      <label>Adventure Rank<input name="adventureRank" type="number" min="1" max="60" defaultValue={settings.adventureRank} /></label>
      <div className="field-control">
        <span className="field-label">World Level</span>
        <Dropdown name="worldLevel" ariaLabel="World Level" defaultValue={String(settings.worldLevel)} options={settingsWorldLevelOptions} disabled={saving} />
      </div>
      <div className="field-control">
        <span className="field-label">Server region</span>
        <Dropdown name="serverRegion" ariaLabel="Server region" defaultValue={settings.serverRegion} options={serverRegionOptions} disabled={saving} />
      </div>
      <label>Server timezone<input name="serverTimeZone" defaultValue={settings.serverTimeZone} /></label>
      <label>Display timezone<input name="displayTimeZone" defaultValue={settings.displayTimeZone} /></label>
      <label>Resin budget / day<input name="resinPerDay" type="number" min="0" max="360" defaultValue={settings.resinPerDay} /></label>
      <label>Resin cap<input name="resinCap" type="number" min="160" max="200" defaultValue={settings.resinCap} /></label>
      <label>Weekly discounted claims<input name="weeklyDiscountedClaims" type="number" min="0" max="3" defaultValue={settings.weeklyDiscountedClaims} /></label>
      <label>Discounts remaining<input name="remainingDiscountedClaims" type="number" min="0" max="3" defaultValue={settings.remainingDiscountedClaims} /></label>
      <label>Enka UID<input name="enkaUid" inputMode="numeric" defaultValue={settings.enkaUid ?? ""} /></label>
      <button className="gold" disabled={saving} aria-busy={saving || undefined}>
        {saving && <Spinner size={16} />}
        {saving ? "Saving settings…" : "Save settings"}
      </button>
    </form>
    {otherProviders.length > 0 && <section className="data-status"><h2>Other data sources</h2>
      {otherProviders.map((p) => <p key={p.provider}>
        <strong>{p.provider === "lunaris-character-list" ? "Character discovery" : p.provider}</strong> · {p.lastSuccessAt ?? "No successful check yet"}{p.lastError && ` · ${p.lastError}`}
      </p>)}
    </section>}
    <p className="notice" aria-live="polite">{notice}</p>
  </div>;
}

function AddPlanForm({ client, planStatuses, onDone }: { client: Api; planStatuses: ReadonlyMap<string, PlanStatus>; onDone: (message: string) => Promise<void> }) {
  const [rows, setRows] = useState<CatalogResponse["characters"]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState<null | "plan" | "wishlist">(null);
  useEffect(() => {
    let alive = true;
    client
      .get<ReadonlyArray<CatalogResponse["characters"][number]>>("/api/catalog/characters")
      .then((list) => { if (alive) setRows(list); })
      .catch(() => { if (alive) setMessage("Catalog could not be loaded."); })
      .finally(() => { if (alive) setLoadingCatalog(false); });
    return () => { alive = false; };
  }, [client]);
  const visibleRows = catalogCharacters(rows);
  const missing = visibleRows.filter((row) => !planStatuses.has(row.id));
  const collection = useCollection(missing, {
    searchText: (row) => `${row.name} ${releaseLabel(row)}`, sortOptions: catalogSort, filterOptions: catalogFilters,
    defaultSort: "version-desc", defaultFilters: catalogFilters.map((option) => option.value),
  });
  const add = async (wishlist: boolean): Promise<void> => {
    if (!selected || submitting) return;
    setSubmitting(wishlist ? "wishlist" : "plan");
    try {
      await createCharacterPlan(client, selected, wishlist);
      await onDone(wishlist ? "Character saved to Wishlist." : "Character plan added.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Character could not be added.");
      setSubmitting(null);
    }
  };
  return <form onSubmit={(event) => { event.preventDefault(); void add(false); }}>
    {loadingCatalog ? (
      <div className="add-catalog-loading" role="status" aria-live="polite">
        <Skeleton width={240} height={16} radius={4} />
        <CatalogModalSkeleton count={6} />
      </div>
    ) : (
      <>
        <p className="catalog-summary" aria-live="polite">{missing.length} of {visibleRows.length} catalog characters are not in your plans.</p>
        <CollectionRegion label="Character catalog" model={collection} surface="catalog" loadingSkeleton={<CatalogModalSkeleton count={4} />}>
          <div className="catalog-list" role="listbox" aria-label="Character catalog">
            {collection.items.map((row) => (
              <button type="button" role="option" aria-selected={selected === row.id} key={row.id} onClick={() => setSelected(row.id)}>
                <img src={toLocalAssetUrl(row.assetUrl) || "/assets/resin-runway-mark.webp"} alt="" loading="lazy" decoding="async" onError={(event) => {
                  if (event.currentTarget.getAttribute("src") !== "/assets/resin-runway-mark.webp") event.currentTarget.src = "/assets/resin-runway-mark.webp";
                }} />
                <span><strong>{row.name}</strong><small>{releaseLabel(row)}{row.releaseState === "prerelease" && " · data may change"}</small></span>
                {selected === row.id && <Check />}
              </button>
            ))}
          </div>
        </CollectionRegion>
        {missing.length === 0 && rows.length > 0 && <p>Every catalog character already has a plan.</p>}
      </>
    )}
    <p className="form-message">{message}</p>
    <div className="dialog-actions">
      <button className="primary" disabled={!selected || submitting !== null} aria-busy={submitting === "plan" || undefined}>
        {submitting === "plan" && <Spinner size={15} />}
        {submitting === "plan" ? "Adding plan…" : "Add plan"}
      </button>
      <button type="button" className="subtle-button" disabled={!selected || submitting !== null} aria-busy={submitting === "wishlist" || undefined} onClick={() => { void add(true); }}>
        {submitting === "wishlist" && <Spinner size={15} />}
        {submitting === "wishlist" ? "Saving to Wishlist…" : "Save to Wishlist"}
      </button>
    </div>
  </form>;
}

type ComparisonField = Readonly<{ name: string; value: number; min: number; max: number }>;
type ComparisonRow = Readonly<{ label: string; current: ComparisonField; target: ComparisonField }>;

function ProgressSelect({ name, value, min, max, label, disabled = false }: ComparisonField & { label: string; disabled?: boolean }) {
  const options = useMemo<ReadonlyArray<DropdownOption>>(
    () => Array.from({ length: max - min + 1 }, (_, index) => {
      const option = String(min + index);
      return { value: option, label: option };
    }),
    [min, max],
  );
  return (
    <Dropdown
      variant="compact"
      name={name}
      defaultValue={String(value)}
      ariaLabel={label}
      options={options}
      disabled={disabled}
      menuMinWidth={96}
    />
  );
}

function ProgressComparisonTable({ label, rows, disabled = false }: { label: string; rows: ReadonlyArray<ComparisonRow>; disabled?: boolean }) {
  return <table className="comparison-table" aria-label={label}>
    <thead><tr><th scope="col">Progress</th><th scope="col">Current</th><th className="comparison-direction" aria-label="Changes to" /><th scope="col">Target</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.label}>
      <th scope="row">{row.label}</th>
      <td><div className="comparison-cell"><span className="comparison-mobile-label">Current</span><ProgressSelect {...row.current} label={`Current ${row.label.toLowerCase()}`} disabled={disabled} /></div></td>
      <td className="comparison-direction" aria-hidden="true"><ArrowRight /></td>
      <td><div className="comparison-cell"><span className="comparison-mobile-label">Target</span><ProgressSelect {...row.target} label={`Target ${row.label.toLowerCase()}`} disabled={disabled} /></div></td>
    </tr>)}</tbody>
  </table>;
}

const priorityOptions: ReadonlyArray<DropdownOption> = ["Must", "Next", "Later"].map((value) => ({ value, label: value }));

function PlanForm({ plan, client, onDone }: { plan: ApiQueueItem; client: Api; onDone: () => Promise<void> }) {
  const [weapons, setWeapons] = useState<CatalogResponse["weapons"]>([]);
  const [characters, setCharacters] = useState<CatalogResponse["characters"]>([]);
  const [loadingWeapons, setLoadingWeapons] = useState(true);
  const [loadingCharacters, setLoadingCharacters] = useState(true);
  const [saving, setSaving] = useState(false);
  const [weaponId, setWeaponId] = useState(plan.weapon?.weaponId ?? "");
  const [characterId, setCharacterId] = useState(plan.characterId);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let alive = true;
    client.get<ReadonlyArray<CatalogResponse["weapons"][number]>>("/api/catalog/weapons")
      .then((list) => { if (alive) setWeapons(list); })
      .catch(() => { if (alive) setMessage("Weapon catalog unavailable."); })
      .finally(() => { if (alive) setLoadingWeapons(false); });
    return () => { alive = false; };
  }, [client]);
  useEffect(() => {
    let alive = true;
    client.get<ReadonlyArray<CatalogResponse["characters"][number]>>("/api/catalog/characters")
      .then((list) => { if (alive) setCharacters(list); })
      .catch(() => { if (alive) setMessage("Character catalog unavailable."); })
      .finally(() => { if (alive) setLoadingCharacters(false); });
    return () => { alive = false; };
  }, [client]);
  const selectedTraveler = parseTravelerProfileId(plan.characterId);
  const travelerAvatarId = selectedTraveler?.avatarId ?? (isGenericTravelerId(plan.characterId) ? (plan.imageUrl?.includes("PlayerGirl") ? "10000007" : "10000005") : null);
  const travelerDropdownOptions = useMemo<ReadonlyArray<DropdownOption>>(() => {
    const travelerOptions = travelerAvatarId === null
      ? []
      : characters.filter((character) => parseTravelerProfileId(character.id)?.avatarId === travelerAvatarId && character.releaseState === "released" && character.source.placeholder !== true);
    return [
      ...(isGenericTravelerId(characterId) ? [{ value: characterId, label: "Choose an element" }] : []),
      ...travelerOptions.map((character) => ({
        value: character.id,
        label: parseTravelerProfileId(character.id)?.label ?? character.name,
      })),
    ];
  }, [characterId, characters, travelerAvatarId]);
  const weaponChoices = planWeaponChoices(weapons, characterId);
  const savedWeapon = plan.weapon && !weapons.some((weapon) => weapon.id === plan.weapon?.weaponId) ? plan.weapon : null;
  const weaponDropdownOptions = useMemo<ReadonlyArray<DropdownOption>>(() => {
    const items: DropdownOption[] = [];
    if (weaponChoices.signature) {
      const sig = weaponChoices.signature;
      const isPrerelease = sig.source.channel === "prerelease";
      items.push({
        value: sig.id,
        label: `${sig.name} · ${sig.rarity}-star`,
        badge: isPrerelease ? "Signature · Prerelease" : "Signature",
        ariaLabel: `${sig.name} · ${sig.rarity}-star · Signature${isPrerelease ? " · Prerelease" : ""}`,
        keywords: `${sig.name} ${sig.weaponType} signature ${isPrerelease ? "prerelease" : ""}`,
      });
    }
    weaponChoices.prerelease.forEach((weapon) => {
      items.push({
        value: weapon.id,
        label: `${weapon.name} · ${weapon.rarity}-star`,
        group: "Prerelease",
        badge: "Prerelease",
        ariaLabel: `${weapon.name} · ${weapon.rarity}-star · Prerelease`,
        keywords: `${weapon.name} ${weapon.weaponType} prerelease`,
      });
    });
    items.push({ value: "", label: "No weapon" });
    if (savedWeapon) {
      items.push({
        value: savedWeapon.weaponId,
        label: `${savedWeapon.name} · ${savedWeapon.rarity}-star`,
      });
    }
    weaponChoices.other.forEach((weapon) => {
      items.push({
        value: weapon.id,
        label: `${weapon.name} · ${weapon.rarity}-star`,
        group: "Other weapons",
        keywords: `${weapon.name} ${weapon.weaponType}`,
      });
    });
    return items;
  }, [weaponChoices, savedWeapon]);

  const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const form = new FormData(event.currentTarget);
    const current = { level: Number(formValue(form, "currentLevel")), ascension: Number(formValue(form, "currentAscension")), talents: [Number(formValue(form, "currentNormal")), Number(formValue(form, "currentSkill")), Number(formValue(form, "currentBurst"))] as [number, number, number] };
    const target = { level: Number(formValue(form, "targetLevel")), ascension: Number(formValue(form, "targetAscension")), talents: [Number(formValue(form, "targetNormal")), Number(formValue(form, "targetSkill")), Number(formValue(form, "targetBurst"))] as [number, number, number] };
    const weapon = weaponId ? { ...(plan.weapon ? { instanceId: plan.weapon.instanceId } : {}), weaponId, currentLevel: Number(formValue(form, "weaponCurrentLevel")), currentAscension: Number(formValue(form, "weaponCurrentAscension")), targetLevel: Number(formValue(form, "weaponTargetLevel")), targetAscension: Number(formValue(form, "weaponTargetAscension")), refinement: Number(formValue(form, "refinement")) } : undefined;
    try {
      await client.send("PATCH", `/api/character-plans/${plan.id}`, { ...(travelerAvatarId === null ? {} : { characterId }), priority: formValue(form, "priority"), roleLabel: formValue(form, "roleLabel"), current, target, ...(weapon ? { weapon } : plan.weapon ? { targetWeaponInstanceId: null } : {}) });
      await onDone();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Plan could not be saved.");
      setSaving(false);
    }
  };
  const characterRows: ReadonlyArray<ComparisonRow> = [
    { label: "Level", current: { name: "currentLevel", value: plan.current.level, min: 1, max: 90 }, target: { name: "targetLevel", value: plan.target.level, min: 1, max: 90 } },
    { label: "Ascension", current: { name: "currentAscension", value: plan.current.ascension, min: 0, max: 6 }, target: { name: "targetAscension", value: plan.target.ascension, min: 0, max: 6 } },
    { label: "Normal Attack", current: { name: "currentNormal", value: plan.current.talents[0], min: 1, max: 10 }, target: { name: "targetNormal", value: plan.target.talents[0], min: 1, max: 10 } },
    { label: "Skill", current: { name: "currentSkill", value: plan.current.talents[1], min: 1, max: 10 }, target: { name: "targetSkill", value: plan.target.talents[1], min: 1, max: 10 } },
    { label: "Burst", current: { name: "currentBurst", value: plan.current.talents[2], min: 1, max: 10 }, target: { name: "targetBurst", value: plan.target.talents[2], min: 1, max: 10 } },
  ];
  const weaponRows: ReadonlyArray<ComparisonRow> = [
    { label: "Weapon level", current: { name: "weaponCurrentLevel", value: plan.weapon?.currentLevel ?? 1, min: 1, max: 90 }, target: { name: "weaponTargetLevel", value: plan.weapon?.targetLevel ?? 90, min: 1, max: 90 } },
    { label: "Weapon ascension", current: { name: "weaponCurrentAscension", value: plan.weapon?.currentAscension ?? 0, min: 0, max: 6 }, target: { name: "weaponTargetAscension", value: plan.weapon?.targetAscension ?? 6, min: 0, max: 6 } },
  ];
  return <form className="plan-form plan-editor" onSubmit={(event) => { void save(event); }}>
    <section className="plan-editor-profile" aria-label={`${plan.name} plan settings`}>
      <img src={toLocalAssetUrl(plan.imageUrl) || "/assets/resin-runway-mark.webp"} alt={`${plan.name} portrait`} onError={(event) => {
        if (event.currentTarget.getAttribute("src") !== "/assets/resin-runway-mark.webp") event.currentTarget.src = "/assets/resin-runway-mark.webp";
      }} />
      <div className="plan-editor-intro"><span>Development plan</span><h3>{plan.name}</h3><p>Set the progress you own now and the build you want to reach.</p><div className="badge-row"><span className={`tag ${plan.priority.toLowerCase()}`}>{plan.priority}</span><span className={`source-badge ${plan.releaseState}`}>{sourceLabel(plan)}</span></div></div>
      <div className="plan-editor-settings">
        {travelerAvatarId !== null && (
          <div className="field-control">
            <span className="field-label">Traveler element</span>
            <Dropdown
              ariaLabel="Traveler element"
              value={characterId}
              options={travelerDropdownOptions}
              loading={loadingCharacters}
              loadingLabel="Loading elements…"
              disabled={saving}
              onChange={setCharacterId}
            />
          </div>
        )}
        <div className="field-control">
          <span className="field-label">Priority</span>
          <Dropdown name="priority" ariaLabel="Priority" defaultValue={plan.priority} options={priorityOptions} disabled={saving} />
        </div>
        <label>Role label<input name="roleLabel" disabled={saving} defaultValue={plan.roleLabel === "Wishlist" ? "" : plan.roleLabel ?? ""} /></label>
      </div>
    </section>
    <section className="plan-editor-section"><div className="plan-editor-section-heading"><div><span>Character progression</span><h3>Current <ArrowRight aria-hidden="true" /> Target</h3></div><p>Base talent levels exclude constellation bonuses.</p></div><ProgressComparisonTable label="Character progress comparison" rows={characterRows} disabled={saving} /></section>
    <section className="plan-editor-section weapon-editor" aria-label="Weapon progression">
      <div className="plan-editor-section-heading"><div><span>Equipped weapon</span><h3>Weapon progression</h3></div></div>
      <div className="weapon-editor-settings">
        <div className="field-control">
          <span className="field-label">Owned / planned weapon</span>
          <Dropdown
            name="weaponId"
            ariaLabel="Owned / planned weapon"
            value={weaponId}
            options={weaponDropdownOptions}
            searchable
            searchPlaceholder="Search weapons…"
            loading={loadingWeapons}
            loadingLabel="Loading weapons…"
            disabled={saving}
            onChange={setWeaponId}
          />
        </div>
        <div className="field-control">
          <span className="field-label">Refinement</span>
          <ProgressSelect name="refinement" min={1} max={5} value={plan.weapon?.refinement ?? 1} label="Refinement" disabled={saving} />
        </div>
      </div>
      <ProgressComparisonTable label="Weapon progress comparison" rows={weaponRows} disabled={saving} />
    </section>
    <p className="form-message" aria-live="polite">{message}</p>
    <div className="dialog-actions plan-editor-actions">
      <span>Saving recalculates shared inventory, Resin, and queue dates.</span>
      <button className="gold" disabled={saving} aria-busy={saving || undefined}>
        {saving && <Spinner size={16} />}
        {saving ? "Saving plan…" : "Save progress and target"}
      </button>
    </div>
  </form>;
}

function EnkaForm({ client, defaultUid, onDone, done }: { done: string[]; client: Api; defaultUid: string; onDone: () => Promise<void> }) {
  const [uid, setUid] = useState(defaultUid);
  const [preview, setPreview] = useState<EnkaPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [selectedPlans, setSelectedPlans] = useState<string[]>([]);
  const [selectedCharacters, setSelectedCharacters] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const load = async (): Promise<void> => {
    if (previewing) return;
    setPreviewing(true);
    setMessage("");
    try {
      const result = await client.send<EnkaPreview>("POST", "/api/import/enka/preview", { uid });
      setPreview(result);
      setSelectedPlans([]);
      setSelectedCharacters([]);
      if (!result.showcaseOpen) setMessage("This profile showcase is closed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Enka preview failed.");
    } finally {
      setPreviewing(false);
    }
  };
  const toggle = (character: EnkaPreview["characters"][number]): void => {
    if (character.planId) setSelectedPlans((values) => values.includes(character.planId!) ? values.filter((id) => id !== character.planId) : [...values, character.planId!]);
    else setSelectedCharacters((values) => values.includes(character.characterId) ? values.filter((id) => id !== character.characterId) : [...values, character.characterId]);
  };
  const apply = async (): Promise<void> => {
    if (!preview || applying) return;
    setApplying(true);
    setMessage("");
    try {
      await client.send("POST", "/api/import/enka/apply", { previewId: preview.previewId, selectedPlanIds: selectedPlans, selectedCharacterIds: selectedCharacters });
      await onDone();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Enka import failed.");
      setApplying(false);
    }
  };
  return <div className="enka-form">
    <label>Public showcase UID<input inputMode="numeric" value={uid} disabled={previewing || applying} onChange={(event) => setUid(event.target.value)} /></label>
    {!preview ? (
      <>
        <button className="gold enka-preview-action" disabled={!/^\d+$/.test(uid) || previewing} aria-busy={previewing || undefined} onClick={() => { void load(); }}>
          {previewing && <Spinner size={15} />}
          {previewing ? "Previewing showcase…" : "Preview showcase"}
        </button>
        {previewing && (
          <div role="status" aria-live="polite" aria-label="Loading Enka showcase preview">
            <EnkaPreviewSkeleton count={3} />
          </div>
        )}
      </>
    ) : (
      <fieldset className="enka-preview">
        <legend>Select updates explicitly</legend>
        {preview.characters.map((character) => {
          const completed = done.includes(character.planId ?? "");
          const selected = character.planId ? selectedPlans.includes(character.planId) : selectedCharacters.includes(character.characterId);
          return <label key={character.characterId}>
            <input type="checkbox" checked={selected} disabled={completed || applying} onChange={() => toggle(character)} />
            <span>
              <strong>{character.name ?? character.characterId}</strong>
              <small>{completed ? "Done · Reopen to import" : character.planId ? "Existing manual plan — current progress only" : "New showcase plan"} · Lv. {character.level} · {character.talents.join("/")}</small>
            </span>
          </label>;
        })}
        {preview.reviewBlockedCharacterIds.length > 0 && <p>Talent order needs review for: {preview.reviewBlockedCharacterIds.join(", ")}</p>}
        <button className="gold" disabled={applying} aria-busy={applying || undefined} onClick={() => { void apply(); }}>
          {applying && <Spinner size={15} />}
          {applying ? "Importing progress…" : "Apply selected"}
        </button>
      </fieldset>
    )}
    <p className="form-message">{message}</p>
  </div>;
}

function Dialog({ title, children, variant, state, onClose }: { title: string; children: ReactNode; variant: "standard" | "wide"; state: "open" | "closing"; onClose: () => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const handleKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") { onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? []).filter((element) => !element.hidden && element.getAttribute("aria-hidden") !== "true");
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.removeEventListener("keydown", handleKey); previous?.focus(); };
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" data-dialog-root="" data-state={state} onMouseDown={onClose}>
      <section ref={dialogRef} className={`dialog${variant === "wide" ? " dialog-wide" : ""}`} data-state={state} role="dialog" aria-modal="true" aria-labelledby={titleId} onMouseDown={(event) => event.stopPropagation()}>
        <header><h2 id={titleId}>{title}</h2><button ref={closeRef} aria-label="Close dialog" onClick={onClose}><X /></button></header>
        {children}
      </section>
      <div className="dialog-portal-layer" data-dialog-portal="" />
    </div>,
    document.body,
  );
}
