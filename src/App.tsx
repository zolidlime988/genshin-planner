import { DROP_RATE_MASTER_V2, WORLD_LEVEL_MASTER_V2 } from "./domain/rates";
import { CraftingBreakdown, MaterialAssetImage, PageHeader, PortraitImage } from "./PresentationParts";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, NavigationType, useLocation, useMatches, useNavigate, useNavigationType } from "react-router-dom";
import {
  ArrowRight, CalendarBlank, Check, Compass, Drop, FloppyDisk, GlobeHemisphereEast, List,
  SidebarSimple, SlidersHorizontal, Trash, UserCircle, WarningCircle,
} from "@phosphor-icons/react";

import type { ApiDailyTask, ApiInventoryItem, ApiQueueItem, BootstrapResponse, CatalogResponse, PlanAction, PlanStatus, WeeklyBoss } from "./shared/api";
import { planReviewPath } from "./shared/brief";
import { materialUsePath } from "./shared/material-use";
import { conversionCount } from "./shared/weekly";
import { isGenericTravelerId, parseTravelerProfileId } from "./shared/traveler";
import { CollectionRegion } from "./CollectionControls";
import { useCollection, type CollectionFilterOption, type CollectionSortOption } from "./useCollection";

import { catalogCharacters, catalogFilters, catalogSort, compareText, formatNumber, materialKindLabel, materialName, planWeaponChoices, releaseLabel, sourceLabel, sum, type CatalogCharacter } from "./presentation";
import { RatesPage } from "./RateTables";
import { Dashboard } from "./Dashboard";
import { WeeklyBosses } from "./WeeklyBosses";
import { EditWeeklyInventory, WeeklyDropsForm } from "./WeeklyDrops";
import { EliteDropsForm } from "./EliteDrops";
import { CharactersPage, Planner, CompletionReview, type CatalogPosition, type PlanControls } from "./PlanViews";
import { UseMaterials } from "./UseMaterials";
import { WorkspaceNav } from "./WorkspaceNav";
import { pagePaths, plannerPath, statuses, type PlanView, type Tab } from "./navigation";
import { AccountPanel, LoginPage } from "./AccountPanel";
import { MasterSyncPanel } from "./MasterSyncPanel";
import { gameDayKey } from "./domain/scheduler";
import { Brand, BrandPanel } from "./ui/Brand";
import { Dialog } from "./ui/Dialog";
import { Dropdown, type DropdownOption } from "./ui/Dropdown";
import { descendingTierIndices, getMaterialTierMeta, tierOneEquivalent } from "./ui/amount-format";
import { InventoryAmounts } from "./ui/InventoryInput";
import { Notice, type NoticeContent } from "./ui/Notice";
import { Tooltip } from "./ui/Tooltip";
import {
  AppShellSkeleton,
  CatalogModalSkeleton,
  EnkaPreviewSkeleton,
  InventoryGridSkeleton,
  Skeleton,
  Spinner,
} from "./ui/Loading";
import { useListMotion, usePresence } from "./ui/motion";


type OpenDialog =
  | { kind: "elite"; task: ApiDailyTask; revision: number }
  | { kind: "weekly"; boss: WeeklyBoss; day: string; revision: number; taskId?: string; editInventory?: boolean }
  | { kind: "materials"; plan: ApiQueueItem; revision: number }
  | { kind: "review"; mode: "single" | "ready"; plans: readonly ApiQueueItem[]; revision: number }
  | { kind: "add" }
  | { kind: "enka" }
  | { kind: "remove" | "plan"; plan: ApiQueueItem };
type DialogState = OpenDialog | { kind: "none" };

function dialogTitle(dialog: OpenDialog) {
  switch (dialog.kind) {
    case "elite": return "Record elite boss drops";
    case "weekly": return dialog.editInventory ? "Weekly boss inventory" : "Record weekly drops";
    case "materials": return "Use Materials";
    case "add": return "Add character";
    case "enka": return "Import Enka showcase";
    case "review": return dialog.mode === "ready" ? "Review ready plans" : "Mark plan as done";
    case "remove": return `Remove ${dialog.plan.name}’s plan?`;
    case "plan": return `Edit ${dialog.plan.name}`;
  }
}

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
const formValue = (form: FormData, name: string): string => { const value = form.get(name); return typeof value === "string" ? value : ""; };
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

const worldLevelOptions: ReadonlyArray<DropdownOption> = WORLD_LEVEL_MASTER_V2.map(({ worldLevel, active }) => {
  const rate = DROP_RATE_MASTER_V2.eliteBoss.find(row => row.worldLevel === worldLevel);
  return {
    value: String(worldLevel),
    label: `World Level ${worldLevel}`,
    description: active && rate ? `${rate.sampleRuns.toLocaleString("en-US")} runs · ${rate.evidence.confidence} confidence` : "Rates not configured",
    ariaLabel: `World Level ${worldLevel}, ${active ? "rates configured" : "rates not configured"}`,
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
  const tab = view && Object.hasOwn(pagePaths, match.id) ? match.id as Tab : undefined;
  // Guides share their originating catalog entry. Keep its position even after visiting another page.
  const catalogKey = match.params.characterId && typeof location.state === "string" ? location.state : location.key;
  const [catalogPositions, setCatalogPositions] = useState<ReadonlyMap<string, CatalogPosition>>(() => new Map());
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [drawer, setDrawer] = useState(false);
  const compactNavigation = useMediaQuery("(max-width: 1100px)");
  const [collapsed, setCollapsed] = useState(false);
  const drawerOpen = compactNavigation && drawer;
  const menuButton = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<DialogState>({ kind: "none" });
  const page = useRef<HTMLElement>(null);
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const openDialog = (next: OpenDialog) => {
    // Capture before inert removes focus from the originating control.
    dialogTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog(next);
  };
  const closeDialog = useCallback(() => setDialog({ kind: "none" }), []);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (wasOpen.current && !drawerOpen && compactNavigation) menuButton.current?.focus({ preventScroll: true });
    wasOpen.current = drawerOpen;
  }, [drawerOpen, compactNavigation]);
  if (drawer && !compactNavigation) setDrawer(false);
  const [lastDialog, setLastDialog] = useState<OpenDialog | null>(null);
  const [notice, setNotice] = useState<NoticeContent | null>(null);
  const [undo, setUndo] = useState<{ kind: "completion"; ids: readonly string[] } | { kind: "materials"; id: string; revision: number } | null>(null);
  const dismissNotice = useCallback(() => { setNotice(null); setUndo(null); }, []);
  const [clock, setClock] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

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
    if (review && !data?.queue.length) setNotice({ tone: "info", message: "No active plans to mark as done." });
    setLastDialog(null);
    if (previous.tab !== tab) {
      setNotice(null);
      setUndo(null);
    }
  } else if (dialog.kind !== "none" && dialog !== lastDialog) {
    setLastDialog(dialog);
  }
  const dialogOpen = dialog.kind !== "none";
  const dialogPresence = usePresence(dialogOpen, 180);
  const activeDialog = dialog.kind !== "none" ? dialog : dialogPresence.mounted ? lastDialog : null;

  useLayoutEffect(() => {
    if (activeDialog || !dialogTrigger.current) return;
    const trigger = dialogTrigger.current;
    dialogTrigger.current = null;
    if (trigger.isConnected && trigger !== document.body && !trigger.matches(":disabled")) trigger.focus({ preventScroll: true });
    else page.current?.focus({ preventScroll: true });
  }, [activeDialog]);

  const refresh = async (): Promise<void> => { setData(await client.getBootstrap()); };
  const serverZone = data?.settings.serverTimeZone;
  const today = data?.today.day;
  const checkLineUpdates = data?.user.provider === "LINE" &&
    (tab === "Dashboard" || tab === "Settings" || tab === "Weekly Bosses" || tab === "Planner");
  useEffect(() => {
    const update = (event?: FocusEvent) => {
      const instant = new Date();
      setClock(instant);
      if (serverZone && today && gameDayKey(instant, serverZone, 4) !== today) {
        client.getBootstrap().then(setData).catch(() => setNotice({ tone: "error", message: "Could not refresh the game day." }));
      } else if (event && checkLineUpdates) {
        // Picking up a LINE reply must not overwrite a newer browser mutation.
        client.getBootstrap().then((next) => setData((current) =>
          current?.user.id === next.user.id && next.revision > current.revision ? next : current,
        )).catch(() => setNotice({ tone: "error", message: "Could not refresh your farming tasks." }));
      }
    };
    const timer = window.setInterval(update, 30_000);
    window.addEventListener("focus", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, [client, serverZone, today, checkLineUpdates]);
  useEffect(() => { if (initialData) return; client.getBootstrap().then(setData).catch((error: unknown) => error instanceof LoginRequired ? setSignedOut(true) : setLoadError(error instanceof Error ? error.message : "Unable to load your planner")); }, [client, initialData]);
  if (signedOut) return <LoginPage client={client}/>;
  if (loadError) return <BrandPanel heading={<><WarningCircle aria-hidden="true" /> Planner unavailable</>}>
    <p role="alert">{loadError}</p>
    <button className="entry-action" onClick={() => window.location.reload()}>Try again</button>
  </BrandPanel>;
  if (!data) return <AppShellSkeleton compact={compactNavigation} />;
  const planStatuses = new Map([...data.queue, ...data.inactivePlans].map((plan) => [plan.characterId, plan.status]));
  const pageTransitionsSupported = typeof document.startViewTransition === "function";
  const animate = pageTransitionsSupported && !reducedMotion;
  const mutate = async (operation: () => Promise<unknown>, success: string, key?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setPendingKey(key ?? null);
    setUndo(null);
    try {
      const result = await operation();
      if (result && typeof result === "object" && "revision" in result && "queue" in result) setData(result as BootstrapResponse);
      else await refresh();
      if (currentEntry.current === location.key) setNotice(success ? { tone: "success", message: success } : null);
      return true;
    } catch (error) {
      setNotice({ tone: "error", message: error instanceof Error ? error.message : "That change could not be saved." });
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
  const removePlan = async (plan: ApiQueueItem) => {
    await mutate(() => client.send("DELETE", `/api/character-plans/${plan.id}`), "Plan removed.", `plan:delete:${plan.id}`);
    if (currentEntry.current === location.key) closeDialog();
  };
  const controls: PlanControls = {
    mutate, busy, pendingKey,
    add: () => openDialog({ kind: "add" }),
    import: () => openDialog({ kind: "enka" }),
    remove: (plan) => openDialog({ kind: "remove", plan }),
    edit: (plan) => openDialog({ kind: "plan", plan }),
    useMaterials: (plan) => openDialog({ kind: "materials", plan, revision: data.revision }),
    editWeeklyInventory: (boss) => {
      setNotice(null);
      openDialog({ kind: "weekly", boss, revision: data.revision, day: data.today.day, editInventory: true });
    },
    recordDrops: (boss, taskId) => {
      setNotice(null);
      openDialog({ kind: "weekly", boss, revision: data.revision, day: data.today.day, ...(taskId && { taskId }) });
    },
    recordEliteDrops: task => {
      setNotice(null);
      openDialog({ kind: "elite", task, revision: data.revision });
    },
    undoMaterials: (id) => void mutate(
      () => client.send("POST", materialUsePath(id), { action: "undo", revision: data.revision }),
      "Upgrade undone. Progress and inventory restored.", `materials:undo:${id}`,
    ),
    inventory: () => openPage("Inventory"),
    navigate: (key) => openPage("Planner", key),
    review: (plan, bulk) => openDialog({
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
      if (action === "complete" || action === "complete-ready") setUndo({ kind: "completion", ids });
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
    setUndo(null);
    setNotice({ tone: "success", message });
  };
  return <>
  <main className={`app-shell${collapsed && !compactNavigation ? " nav-collapsed" : ""}`}
    aria-label="Resin Runway" inert={!!activeDialog} aria-hidden={!!activeDialog || undefined}>
    <header className="topbar" inert={drawerOpen} aria-hidden={drawerOpen || undefined}>
      <button ref={menuButton} className="menu-toggle" aria-controls="workspace-nav"
        aria-expanded={compactNavigation ? drawerOpen : !collapsed}
        aria-label={compactNavigation ? "Open navigation" : collapsed ? "Expand navigation" : "Collapse navigation"}
        onClick={() => compactNavigation ? setDrawer(true) : setCollapsed(!collapsed)}>
        {compactNavigation ? <List size={22} /> : <SidebarSimple size={22} />}
      </button>
      {compactNavigation ? <Brand onNavigate={openPage} /> : <strong className="current-page" key={tab}>{tab ?? "Resin Runway"}</strong>}
      <div className="top-meta">
        <CalendarBlank size={18} aria-hidden="true" />
        <span className="full-date">{date(false)}</span>
        <span className="compact-date">{date(true)}</span>
        <WorldLevelPicker
          key={location.key}
          value={data.settings.worldLevel}
          saving={pendingKey === "world-level"}
          onChange={(worldLevel) => {
            void mutate(() => client.send("PATCH", "/api/settings", { worldLevel }), `World Level ${worldLevel} saved.`, "world-level");
          }}
        />
      </div>
    </header>
    <WorkspaceNav data={data} tab={tab} compact={compactNavigation} collapsed={!compactNavigation && collapsed}
      open={drawerOpen} onClose={() => setDrawer(false)} onNavigate={openPage} />
    <section ref={page} className="content" key={tab} aria-label={`${tab ?? "Unknown"} page`} tabIndex={0} inert={drawerOpen} aria-hidden={drawerOpen || undefined}>
      <div className={`view-transition${!pageTransitionsSupported || navigationType === NavigationType.Pop ? " view-transition-fallback" : ""}`}>
        {tab === "Dashboard" && <Dashboard {...shared} />}
        {tab === "Characters" && <CharactersPage key={catalogKey} client={client} planStatuses={planStatuses}
          initialPosition={catalogPositions.get(catalogKey)}
          onOpenGuide={(position) => setCatalogPositions((positions) => new Map(positions).set(catalogKey, position))}
          adding={busy} addingCharacterId={addingCharacterId} onAdd={addCatalogPlan} />}
        {tab === "Planner" && view && <Planner {...shared} view={view} />}
        {tab === "Weekly Bosses" && <WeeklyBosses {...shared} />}
        {tab === "Inventory" && <InventoryPage {...shared} setNotice={setNotice} refresh={refresh} />}
        {(tab === "Domains" || tab === "Bosses") && <RatesPage data={data} kind={tab} client={client} />}
        {tab === "Settings" && <SettingsPage {...shared} setNotice={setNotice} refresh={refresh} />}
        {!tab && <div className="paper quiet-day"><div><h1>Page not found</h1>
          <Link to={pagePaths.Dashboard} replace>Go to Dashboard</Link>
        </div></div>}
      </div>
    </section>
    <Notice content={notice} onDismiss={dismissNotice} busy={busy} inert={drawerOpen}
      onUndo={undo?.kind === "completion" ? () => void controls.action("undo", undo.ids)
        : undo?.kind === "materials" && undo.revision === data.revision && undo.id === data.undoMaterialPlanId
          ? () => controls.undoMaterials(undo.id) : undefined} />
  </main>
  {activeDialog && <Dialog
    title={dialogTitle(activeDialog)}
    variant={activeDialog.kind === "plan" || activeDialog.kind === "materials" ? "wide" : activeDialog.kind === "remove" ? "compact" : "standard"}
    locked={["remove", "materials", "weekly", "elite"].includes(activeDialog.kind) && busy}
    state={dialogPresence.state}
    onClose={closeDialog}>
    {activeDialog.kind === "elite" && <EliteDropsForm task={activeDialog.task} data={data} busy={busy}
      stale={dialogOpen && (data.revision !== activeDialog.revision || data.today.day !== activeDialog.task.day)}
      error={notice?.tone === "error" ? notice.message : ""} onClose={closeDialog}
      onSave={async eliteDrops => {
        const { task, revision } = activeDialog;
        const saved = await mutate(
          () => client.send("PUT", "/api/daily-tasks", {
            revision, day: task.day, id: task.id, checked: true, ...(eliteDrops && { eliteDrops }),
          }),
          !eliteDrops ? "Task done. You can add drops here until reset."
            : eliteDrops.share ? "Drops added to Inventory and WL 9 statistics." : "Elite boss drops added to Inventory.",
          `task:${task.id}`,
        );
        if (saved && currentEntry.current === location.key) closeDialog();
      }} />}
    {activeDialog.kind === "weekly" && <WeeklyDropsForm boss={activeDialog.boss} data={data} busy={busy}
      editInventory={!!activeDialog.editInventory}
      stale={dialogOpen && (data.revision !== activeDialog.revision || data.today.day !== activeDialog.day)}
      error={notice?.tone === "error" ? notice.message : ""} onClose={closeDialog}
      onSave={async (drops) => {
        const { boss, taskId, revision, day } = activeDialog;
        const saved = activeDialog.editInventory ? await mutate(
          () => client.send("PUT", "/api/weekly-bosses/inventory", { revision, sourceId: boss.sourceId, items: drops }),
          "Inventory saved. Plans recalculated.", `inventory:${boss.sourceId}`,
        ) : await mutate(
          () => client.send("PUT", taskId ? "/api/daily-tasks" : "/api/weekly-bosses", {
            revision, day, checked: true, ...(taskId ? { id: taskId } : { sourceId: boss.sourceId }),
            ...(drops.length > 0 && { drops }),
          }),
          drops.length ? "Weekly drops added to Inventory." : "Weekly claim recorded. You can add drops in Weekly Bosses.",
          taskId ? `task:${taskId}` : `weekly:${boss.sourceId}`,
        );
        if (saved && currentEntry.current === location.key) closeDialog();
      }} />}
    {activeDialog.kind === "remove" && <>
      <p>This deletes the saved goals and progress for {activeDialog.plan.name}. Your shared inventory stays the same.
        {activeDialog.plan.status !== "wishlist" && " To keep the plan, mark it as done instead."}</p>
      <div className="dialog-actions">
        <button className="subtle-button" onClick={closeDialog} disabled={busy}>Cancel</button>
        <button className="primary danger" disabled={busy} aria-busy={busy || undefined} onClick={() => void removePlan(activeDialog.plan)}>
          {busy ? <Spinner size={16} /> : <Trash />} {busy ? "Removing…" : "Remove plan"}
        </button>
      </div>
    </>}
    {activeDialog.kind === "review" && <CompletionReview plans={activeDialog.plans} bulk={activeDialog.mode === "ready"} controls={controls} revision={activeDialog.revision} inventory={data.inventoryItems} />}
    {activeDialog.kind === "materials" && <UseMaterials plan={activeDialog.plan} revision={activeDialog.revision}
      data={data} client={client} busy={busy} closing={!dialogOpen} onClose={closeDialog}
      onRefresh={async () => {
        await mutate(() => client.getBootstrap(), "Planner refreshed.");
        if (currentEntry.current === location.key) closeDialog();
      }}
      onApply={async (upgrade) => {
        const { plan, revision } = activeDialog;
        const saved = await mutate(
          () => client.send("POST", materialUsePath(plan.id), { action: "apply", revision, ...upgrade }),
          `${plan.name} upgraded. You can undo this until your next change.`,
        );
        if (currentEntry.current !== location.key) return;
        closeDialog();
        if (saved) setUndo({ kind: "materials", id: plan.id, revision: revision + 1 });
      }} />}
    {activeDialog.kind === "add" && <AddPlanForm client={client} planStatuses={planStatuses} onDone={savedDialog} />}
    {activeDialog.kind === "enka" && <EnkaForm client={client} defaultUid={data.settings.enkaUid ?? ""} done={data.inactivePlans.filter((p) => p.status === "done").map((p) => p.id)} onDone={() => savedDialog("Selected showcase progress imported.")} />}
    {activeDialog.kind === "plan" && <PlanForm plan={activeDialog.plan} client={client} onDone={() => savedDialog("Progress and target updated.")} />}
  </Dialog>}
  </>;
}

type DataPageProps = {
  data: BootstrapResponse;
  client: Api;
  setNotice: (value: NoticeContent) => void;
  refresh: () => Promise<void>;
};

function InventoryPage({ data, client, controls, setNotice, refresh }: DataPageProps & { controls: PlanControls }) {
  const inventoryGrid = useListMotion<HTMLDivElement>();
  const [pinned, setPinned] = useState<{ item: ApiInventoryItem; order: string[] } | null>(null);
  const inventoryItems = useMemo(() => {
    if (!pinned || data.inventoryItems.some(item => item.materialId === pinned.item.materialId)) return data.inventoryItems;
    // Saving the last unit as zero can remove a card while the user is editing another tier.
    return [...data.inventoryItems, { ...pinned.item, owned: pinned.item.owned.map(() => 0), needed: [] }];
  }, [data.inventoryItems, pinned]);
  const sortOptions: ReadonlyArray<CollectionSortOption<ApiInventoryItem>> = [
    { value: "needed-desc", label: "Still needed · Highest", compare: (left, right) => tierOneEquivalent(right.needed) - tierOneEquivalent(left.needed) || compareText(materialName(left), materialName(right)) },
    { value: "needed-asc", label: "Still needed · Lowest", compare: (left, right) => tierOneEquivalent(left.needed) - tierOneEquivalent(right.needed) || compareText(materialName(left), materialName(right)) },
    { value: "name-asc", label: "Material name · A to Z", compare: (left, right) => compareText(materialName(left), materialName(right)) },
    { value: "name-desc", label: "Material name · Z to A", compare: (left, right) => compareText(materialName(right), materialName(left)) },
    { value: "owned-desc", label: "Owned · Highest", compare: (left, right) => sum(right.owned) - sum(left.owned) || compareText(materialName(left), materialName(right)) },
    { value: "owned-asc", label: "Owned · Lowest", compare: (left, right) => sum(left.owned) - sum(right.owned) || compareText(materialName(left), materialName(right)) },
  ];
  const kinds = [...new Set(inventoryItems.map((item) => materialKindLabel(item.kind)))].sort(compareText);
  const filterOptions: ReadonlyArray<CollectionFilterOption<ApiInventoryItem>> = kinds.map((label) => ({ value: `kind:${label}`, label, group: "Material type", matches: (item) => materialKindLabel(item.kind) === label }));
  const bosses = new Map(data.weekly.bosses.flatMap(boss => boss.drops.map(drop => [drop.materialId, boss] as const)));
  const visibleIds = new Set(inventoryItems.map(item => item.materialId));
  const conversions = data.queue.flatMap(plan => plan.estimate.weeklyConversions ?? []);
  const collection = useCollection(inventoryItems, { searchText: (item) => {
    const boss = bosses.get(item.materialId);
    // A sibling with zero stock and no plan has no card. Let searching for it find its boss editor.
    const unlisted = boss?.drops.filter(drop => !visibleIds.has(drop.materialId)).map(drop => drop.name).join(" ");
    return [materialName(item), materialKindLabel(item.kind), item.kind, boss?.name, unlisted].join(" ");
  }, sortOptions, filterOptions, defaultSort: "needed-desc" });
  const displayedItems = useMemo(() => {
    if (!pinned) return collection.items;
    const byId = new Map(inventoryItems.map((entry) => [entry.materialId, entry]));
    return pinned.order.map((id) => byId.get(id)).filter((entry): entry is ApiInventoryItem => entry !== undefined);
  }, [collection.items, inventoryItems, pinned]);
  const save = async (item: ApiInventoryItem, amounts: readonly number[]): Promise<boolean> => {
    try {
      await client.send("PUT", `/api/inventory/${item.materialId}`, { amounts });
      await refresh();
      setNotice({ tone: "success", message: `${item.name} inventory saved.` });
      return true;
    } catch {
      setNotice({ tone: "error", message: "Inventory could not be saved." });
      return false;
    }
  };
  return <div className="data-page">
    <PageHeader title="Materials needed by active plans" />
    <p className="page-note">Plans use shared materials in queue order. Three lower-tier items craft one higher tier. Enter EXP as points.</p>
    <CollectionRegion label="Inventory" model={collection} surface="inventory" loadingSkeleton={<InventoryGridSkeleton count={4} />}>
      <div className="inventory-grid" ref={inventoryGrid}>{displayedItems.map((item) => {
        const remainingNeed = sum(item.needed);
        const boss = bosses.get(item.materialId);
        const converted = boss ? conversionCount(conversions, item.materialId) : 0;
        const tierCount = Math.max(1, item.owned.length, item.needed.length);
        const isMultiTier = tierCount > 1;
        const tiers = isMultiTier ? descendingTierIndices(tierCount) : [];
        const hasCrafting = isMultiTier && item.crafted?.some((amount) => amount > 0);
        return <article
          key={item.materialId}
          onFocusCapture={() => {
            setPinned((current) => current ?? { item, order: collection.items.map((entry) => entry.materialId) });
          }}
          onBlurCapture={(event) => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            setPinned(null);
          }}
        >
          <MaterialAssetImage src={item.imageUrl} materialId={item.materialId} />
          <div><h2>{materialName(item)}</h2><small>{materialKindLabel(item.kind)}</small>
            {boss && <EditWeeklyInventory boss={boss} onEdit={controls.editWeeklyInventory} disabled={controls.busy} label="Edit all drops" />}
          </div>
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
            {converted > 0 && <Tooltip label={`Dream Solvent conversions for ${materialName(item)}`}
              heading="Dream Solvent" triggerClassName="inv-craft-tag"
              content={`Plans count ${converted} more from this boss. Owned shows the exact item in your bag. Use Materials previews which drops to convert.`}>
              {converted} to convert
            </Tooltip>}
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
  </div>;
}
const settingsWorldLevelOptions: ReadonlyArray<DropdownOption> = worldLevelOptions.map(option => ({
  ...option,
  label: `${option.value}${!WORLD_LEVEL_MASTER_V2[Number(option.value)]?.active ? " · not configured" : ""}`,
}));

const serverRegionOptions: ReadonlyArray<DropdownOption> = ["Asia", "America", "Europe", "TW_HK_MO"].map((region) => ({
  value: region,
  label: region,
}));

function SettingsPage({ data, client, setNotice, refresh }: DataPageProps) {
  const { settings } = data;
  const [saving, setSaving] = useState(false);
  const otherProviders = data.dataStatus.providers.filter((p) => p.provider !== "lunaris");
  const zones = useMemo(() => {
    if (!Intl.supportedValuesOf) return [];
    // Keep older saved aliases selectable even when the browser only lists a newer name.
    const names = new Set(["UTC", settings.serverTimeZone, settings.displayTimeZone, ...Intl.supportedValuesOf("timeZone")]);
    return [...names].map((value) => ({ value, label: value, keywords: value.replaceAll("_", " ") }));
  }, [settings.serverTimeZone, settings.displayTimeZone]);
  const zoneField = (name: "displayTimeZone" | "serverTimeZone", label: string) => zones.length
    ? <div className="field-control">
        <span className="field-label">{label}</span>
        <Dropdown key={settings[name]} name={name} ariaLabel={label} defaultValue={settings[name]} options={zones}
          disabled={saving} menuMinWidth={250} searchable searchPlaceholder="Find a city or timezone" />
      </div>
    : <label>{label}<input name={name} required defaultValue={settings[name]} /></label>;
  const sourceTime = (iso: string | null) => {
    if (!iso) return "No successful check yet";
    const time = new Date(iso);
    if (Number.isNaN(time.valueOf())) return iso;
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: settings.displayTimeZone, dateStyle: "medium", timeStyle: "short",
    }).format(time);
  };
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
    try { await client.send("PATCH", "/api/settings", body); await refresh(); setNotice({ tone: "success", message: "Settings saved." }); }
    catch (error) { setNotice({ tone: "error", message: error instanceof Error ? error.message : "Settings could not be saved." }); }
    finally { setSaving(false); }
  };
  return <div className="data-page settings-page">
    <AccountPanel data={data} client={client}/>
    <form className="settings-form" aria-labelledby="forecast-title" onSubmit={(event) => { void save(event); }}>
      <header className="account-title">
        <span className="setting-icon"><SlidersHorizontal weight="duotone" size={23} aria-hidden /></span>
        <h2 id="forecast-title">Forecast configuration</h2>
      </header>
      <section className="forecast-row" aria-labelledby="forecast-profile">
        <h3 id="forecast-profile"><UserCircle weight="duotone" aria-hidden />Game profile</h3>
        <div className="forecast-fields">
          <label>Adventure Rank<input name="adventureRank" type="number" required min="1" max="60" defaultValue={settings.adventureRank} /></label>
          <div className="field-control">
            <span className="field-label">World Level</span>
            <Dropdown key={settings.worldLevel} name="worldLevel" ariaLabel="World Level" defaultValue={String(settings.worldLevel)}
              options={settingsWorldLevelOptions} disabled={saving} menuMinWidth={220} />
          </div>
          <label className="forecast-uid">Enka UID<input name="enkaUid" inputMode="numeric" pattern="[0-9]+" placeholder="Optional" defaultValue={settings.enkaUid ?? ""} /></label>
        </div>
      </section>
      <section className="forecast-row" aria-labelledby="forecast-server">
        <h3 id="forecast-server"><GlobeHemisphereEast weight="duotone" aria-hidden />Server &amp; time</h3>
        <div className="forecast-fields forecast-zones">
          <div className="field-control">
            <span className="field-label">Server region</span>
            <Dropdown name="serverRegion" ariaLabel="Server region" defaultValue={settings.serverRegion} options={serverRegionOptions} disabled={saving} />
          </div>
          {zoneField("serverTimeZone", "Server timezone")}
          {zoneField("displayTimeZone", "Display timezone")}
        </div>
      </section>
      <section className="forecast-row" aria-labelledby="forecast-resin">
        <h3 id="forecast-resin"><Drop weight="duotone" aria-hidden />Resin &amp; claims</h3>
        <div className="forecast-fields forecast-resin">
          <label>Resin budget / day<input name="resinPerDay" type="number" required min="0" max="360" defaultValue={settings.resinPerDay} /></label>
          <label>Resin cap<input name="resinCap" type="number" required min="160" max="200" defaultValue={settings.resinCap} /></label>
          <label>Weekly discounted claims<input name="weeklyDiscountedClaims" type="number" required min="0" max="3" defaultValue={settings.weeklyDiscountedClaims} /></label>
          <label>Starting discounts this week<input key={data.weekly.start} name="remainingDiscountedClaims" type="number" required min="0" max="3" defaultValue={settings.remainingDiscountedClaims} /></label>
        </div>
      </section>
      <button className="primary" disabled={saving} aria-busy={saving || undefined}>
        {saving ? <Spinner size={16} /> : <FloppyDisk aria-hidden />}
        {saving ? "Saving settings…" : "Save settings"}
      </button>
    </form>
    {data.user.role === "admin" && <MasterSyncPanel client={client} zone={settings.displayTimeZone} onUpdated={refresh} />}
    {otherProviders.length > 0 && <section className="data-status"><h2>Other data sources</h2>
      {otherProviders.map((p) => <div key={p.provider}>
        <strong>{p.provider === "lunaris-character-list" ? "Character discovery" : p.provider}</strong>
        <span>{sourceTime(p.lastSuccessAt)}</span>
        {p.lastError && <p>{p.lastError}</p>}
      </div>)}
    </section>}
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
  const choices = useListMotion<HTMLDivElement>();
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
          <div ref={choices} className="catalog-list" role="listbox" aria-label="Character catalog">
            {collection.items.map((row) => (
              <button type="button" role="option" aria-selected={selected === row.id} key={row.id} onClick={() => setSelected(row.id)}>
                <PortraitImage src={row.assetUrl} lazy />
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
      <PortraitImage src={plan.imageUrl} alt={`${plan.name} portrait`} />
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
      <span>Editing progress keeps inventory unchanged. Use Materials deducts the cost of upgrades.</span>
      <button className="primary" disabled={saving} aria-busy={saving || undefined}>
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
        <button className="primary enka-preview-action" disabled={!/^\d+$/.test(uid) || previewing} aria-busy={previewing || undefined} onClick={() => { void load(); }}>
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
        <button className="primary" disabled={applying} aria-busy={applying || undefined} onClick={() => { void apply(); }}>
          {applying && <Spinner size={15} />}
          {applying ? "Importing progress…" : "Apply selected"}
        </button>
      </fieldset>
    )}
    <p className="form-message">{message}</p>
  </div>;
}
