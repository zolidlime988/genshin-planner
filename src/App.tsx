import { MaterialAssetImage, PageHeader } from "./PresentationParts";
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import {
  ArrowRight, Backpack, CalendarBlank, CaretDown, Check,
  Compass, GearSix, House, List, Sparkle, ShieldChevron,
  Sword, UsersThree, WarningCircle, X,
} from "@phosphor-icons/react";

import type { ApiInventoryItem, ApiQueueItem, BootstrapResponse, CatalogResponse, PlanAction, PlanStatus } from "./shared/api";
import { isGenericTravelerId, parseTravelerProfileId } from "./shared/traveler";
import { CollectionRegion } from "./CollectionControls";
import { useCollection, type CollectionFilterOption, type CollectionSortOption } from "./useCollection";

import { catalogCharacters, catalogFilters, catalogSort, compareText, formatNumber, materialKindLabel, materialName, planWeaponChoices, releaseLabel, sourceLabel, sum, type CatalogCharacter } from "./presentation";
import { CharactersPage, Dashboard, Planner, CompletionReview, type PlanView, type PlanControls } from "./PlanViews";
import { MasterSyncPanel } from "./MasterSyncPanel";
import { gameDayKey } from "./domain/scheduler";


type Tab = "Dashboard" | "Characters" | "Planner" | "Inventory" | "Domains" | "Bosses" | "Settings";
type DialogState = { kind: "review"; mode: "single" | "ready"; plans: readonly ApiQueueItem[]; revision: number } | { kind: "none" } | { kind: "add" } | { kind: "enka" } | { kind: "plan"; plan: ApiQueueItem };
type PageTransitionDocument = Document & { startViewTransition?: (update: () => void) => unknown };
type EnkaPreview = Readonly<{ previewId: string; showcaseOpen: boolean; characters: ReadonlyArray<Readonly<{ characterId: string; planId?: string; name?: string; level: number; ascension: number; talents: readonly [number, number, number] }>>; reviewBlockedCharacterIds: ReadonlyArray<string> }>;
export type DashboardViewModel = BootstrapResponse;
export type Api = {
  getBootstrap(): Promise<BootstrapResponse>;
  get<T = unknown>(path: string): Promise<T>;
  send<T = unknown>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T>;
};

const request = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "object" && body.error !== null && "message" in body.error && typeof body.error.message === "string" ? body.error.message : null;
    throw new Error(message ?? `Request failed (${response.status})`);
  }
  return response.json();
};
const api: Api = {
  getBootstrap: () => request<BootstrapResponse>("/api/bootstrap"),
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

function WorldLevelPicker({ value, onChange }: { value: number; onChange: (worldLevel: number) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const closeWithEscape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeWithEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeWithEscape);
    };
  }, [open]);
  return <div className="world-level-picker" ref={rootRef}>
    <button ref={triggerRef} type="button" className="world-level-trigger" aria-label={`World Level ${value}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={listboxId} onClick={() => setOpen((visible) => !visible)}>
      <Compass aria-hidden="true" />
      <span>World Level</span>
      <strong>{value}</strong>
      <CaretDown aria-hidden="true" />
    </button>
    {open && <div id={listboxId} className="world-level-menu" role="listbox" aria-label="World Level options">
      {Array.from({ length: 12 }, (_, worldLevel) => {
        const unavailable = worldLevel >= 9;
        return <button key={worldLevel} type="button" role="option" aria-selected={worldLevel === value} aria-label={`World Level ${worldLevel}, ${unavailable ? "rates not configured" : "rates configured"}`} onClick={() => { setOpen(false); onChange(worldLevel); }}>
          <span><strong>World Level {worldLevel}</strong><small>{unavailable ? "Rates not configured" : "Captured rates available"}</small></span>
          {worldLevel === value && <Check aria-hidden="true" />}
        </button>;
      })}
    </div>}
  </div>;
}

export function App({ initialData, client = api }: { initialData?: BootstrapResponse; client?: Api }) {
  const [data, setData] = useState<BootstrapResponse | null>(initialData ?? null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [drawer, setDrawer] = useState(false);
  const compactNavigation = useMediaQuery("(max-width: 1100px)");
  const [dialog, setDialog] = useState<DialogState>({ kind: "none" });
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<PlanView>("queue");
  const [clock, setClock] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<readonly string[]>([]);
  const refresh = async (): Promise<void> => { setData(await client.getBootstrap()); };
  const serverZone = data?.settings.serverTimeZone;
  const today = data?.today.day;
  useEffect(() => {
    const update = () => {
      const instant = new Date();
      setClock(instant);
      if (serverZone && today && gameDayKey(instant, serverZone, 4) !== today) {
        client.getBootstrap().then(setData).catch(() => setNotice("Could not refresh the game day."));
      }
    };
    const timer = window.setInterval(update, 30_000);
    window.addEventListener("focus", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, [client, serverZone, today]);
  useEffect(() => { if (initialData) return; client.getBootstrap().then(setData).catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "Unable to load your planner")); }, [client, initialData]);
  if (loadError) return <main className="state-card" aria-label="Resin Runway"><WarningCircle size={38} /><h1>Planner unavailable</h1><p>{loadError}</p><button onClick={() => window.location.reload()}>Try again</button></main>;
  if (!data) return <main className="state-card" aria-label="Resin Runway"><Sparkle size={38} /><h1>Loading your runway</h1><p>Checking your plans and captured rates.</p></main>;
  const planStatuses = new Map([...data.queue, ...data.inactivePlans].map((plan) => [plan.characterId, plan.status]));
  const activeNavIndex = nav.findIndex(([label]) => label === tab);
  const pageTransitionsSupported = typeof document !== "undefined" && typeof (document as PageTransitionDocument).startViewTransition === "function";
  const mutate = async (operation: () => Promise<unknown>, success: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setUndo([]);
    try {
      const result = await operation();
      if (result && typeof result === "object" && "revision" in result && "queue" in result) setData(result as BootstrapResponse);
      else await refresh();
      setNotice(success);
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That change could not be saved.");
      await refresh().catch(() => undefined);
      return false;
    } finally { setBusy(false); }
  };
  const openTab = (next: Tab): void => {
    if (next === tab) { setDrawer(false); return; }
    const changePage = (): void => { setTab(next); setDrawer(false); setNotice(""); setUndo([]); };
    const prefersReducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const transitionDocument = document as PageTransitionDocument;
    if (prefersReducedMotion || typeof transitionDocument.startViewTransition !== "function") { changePage(); return; }
    transitionDocument.startViewTransition(() => { flushSync(changePage); });
  };
  const controls: PlanControls = {
    mutate, busy,
    add: () => setDialog({ kind: "add" }),
    import: () => setDialog({ kind: "enka" }),
    edit: (plan) => setDialog({ kind: "plan", plan }),
    inventory: () => openTab("Inventory"),
    navigate: (key) => { setView(key); openTab("Planner"); },
    review: (plan, bulk) => setDialog({
      kind: "review", mode: bulk ? "ready" : "single", revision: data.revision,
      plans: bulk ? data.queue.filter((p) => p.ready) : plan ? [plan] : data.queue,
    }),
    action: async (action, ids, revision = data.revision) => {
      const name = [...data.queue, ...data.inactivePlans].find((p) => p.id === ids[0])?.name;
      const done = `${ids.length === 1 ? name : `${ids.length} plans`} marked as done.`;
      const messages: Record<PlanAction, string> = { start: `${name} is in progress.`, complete: done, "complete-ready": done,
        undo: "Completion undone. Previous progress restored.", reopen: `${name} reopened. Achieved progress kept.` };
      const saved = await mutate(() => client.send("POST", "/api/character-plans/actions", { action, ids, revision }), messages[action]);
      setDialog({ kind: "none" });
      if (!saved) return;
      if (action === "complete" || action === "complete-ready") setUndo(ids);
      if (action === "reopen" || (action === "undo" && view === "done")) setView("queue");
    },
  };
  const shared = { data, client, controls };
  const addCatalogPlan = async (character: CatalogCharacter): Promise<void> => {
    if (planStatuses.has(character.id)) return;
    const saved = await mutate(async () => (await createCharacterPlan(client, character.id)).state,
      `${character.name} added to the build queue.`);
    if (saved) setView("queue");
  };
  const date = (compact: boolean) => new Intl.DateTimeFormat("en-US", { timeZone: data.settings.displayTimeZone,
    weekday: "short", month: compact ? "short" : "long", day: "numeric", ...(compact ? {} : { year: "numeric" }) }).format(clock);
  const savedDialog = async (message: string) => {
    await refresh();
    if (dialog.kind === "add" || (dialog.kind === "plan" && dialog.plan.status === "wishlist")) setView(message.includes("Wishlist") ? "wishlist" : "queue");
    setDialog({ kind: "none" });
    setUndo([]);
    setNotice(message);
  };
  return <>
  <main className="app-shell" aria-label="Resin Runway" inert={dialog.kind !== "none" ? true : undefined} aria-hidden={dialog.kind !== "none" ? true : undefined}>
    <header className="topbar">
      <button className="round-button mobile-nav" aria-label="Open navigation" onClick={() => setDrawer(true)}><List /></button>
      <div className="brand"><img src="/assets/resin-runway-icon.svg" width="55" height="55" alt="" /><strong>Resin Runway</strong></div>
      <div className="top-meta"><CalendarBlank /><span>{date(false)}</span><i /><WorldLevelPicker value={data.settings.worldLevel} onChange={(worldLevel) => { void mutate(() => client.send("PATCH", "/api/settings", { worldLevel }), `World Level ${worldLevel} saved.`); }} /></div>
      <span className="compact-date">{date(true)}</span>
    </header>
    <aside className={`sidebar${drawer ? " is-open" : ""}`} inert={compactNavigation && !drawer ? true : undefined} aria-hidden={compactNavigation && !drawer ? true : undefined}>
      <button className="drawer-close" aria-label="Close navigation" onClick={() => setDrawer(false)}><X /></button>
      <nav aria-label="Primary navigation" style={{ "--active-nav-index": activeNavIndex } as CSSProperties}>{nav.map(([label, icon]) => <button key={label} className={tab === label ? "active" : ""} aria-current={tab === label ? "page" : undefined} onClick={() => openTab(label)}><Icon icon={icon} />{label}</button>)}</nav>
      <img className="sidebar-compass" src="/assets/resin-runway-mark.webp" alt="" />
    </aside>
    <section className="content" key={tab} aria-label={`${tab} page`} tabIndex={0}>
      <div className={`view-transition${pageTransitionsSupported ? "" : " view-transition-fallback"}`}>
        {notice && tab !== "Inventory" && tab !== "Settings" && <div className="save-notice" role="status">
          <span>{notice}</span>
          {undo.length > 0 && <button className="text-button" disabled={busy} onClick={() => void controls.action("undo", undo)}>Undo</button>}
          <button className="text-button" aria-label="Dismiss notice" onClick={() => setNotice("")}><X /></button>
        </div>}
        {tab === "Dashboard" && <Dashboard {...shared} />}
        {tab === "Characters" && <CharactersPage client={client} planStatuses={planStatuses} adding={busy} onAdd={addCatalogPlan} />}
        {tab === "Planner" && <Planner {...shared} view={view} />}
        {tab === "Inventory" && <InventoryPage {...shared} setNotice={setNotice} refresh={refresh} notice={notice} />}
        {(tab === "Domains" || tab === "Bosses") && <RatesPage data={data} kind={tab} />}
        {tab === "Settings" && <SettingsPage {...shared} setNotice={setNotice} refresh={refresh} notice={notice} />}
      </div>
    </section>
  </main>
  {dialog.kind !== "none" && <Dialog
    title={dialog.kind === "add" ? "Add character" : dialog.kind === "enka" ? "Import Enka showcase"
      : dialog.kind === "review" ? (dialog.mode === "ready" ? "Review ready plans" : "Mark plan as done") : `Edit ${dialog.plan.name}`}
    variant={dialog.kind === "plan" ? "wide" : "standard"} onClose={() => setDialog({ kind: "none" })}>
    {dialog.kind === "review" && <CompletionReview plans={dialog.plans} bulk={dialog.mode === "ready"} controls={controls} revision={dialog.revision} inventory={data.inventoryItems} />}
    {dialog.kind === "add" && <AddPlanForm client={client} planStatuses={planStatuses} onDone={savedDialog} />}
    {dialog.kind === "enka" && <EnkaForm client={client} defaultUid={data.settings.enkaUid ?? ""} done={data.inactivePlans.filter((p) => p.status === "done").map((p) => p.id)} onDone={() => savedDialog("Selected showcase progress imported.")} />}
    {dialog.kind === "plan" && <PlanForm plan={dialog.plan} client={client} onDone={() => savedDialog("Progress and target updated.")} />}
  </Dialog>}
  </>;
}

const printable = (value: unknown, fallback = "—"): string => typeof value === "string" || typeof value === "number" ? String(value) : fallback;
function InventoryPage({ data, client, setNotice, refresh, notice }: { data: BootstrapResponse; client: Api; setNotice: (value: string) => void; refresh: () => Promise<void>; notice: string }) {
  const sortOptions: ReadonlyArray<CollectionSortOption<ApiInventoryItem>> = [
    { value: "name-asc", label: "Material name · A to Z", compare: (left, right) => compareText(materialName(left), materialName(right)) },
    { value: "name-desc", label: "Material name · Z to A", compare: (left, right) => compareText(materialName(right), materialName(left)) },
    { value: "needed-desc", label: "Still needed · Highest", compare: (left, right) => sum(right.needed) - sum(left.needed) },
    { value: "needed-asc", label: "Still needed · Lowest", compare: (left, right) => sum(left.needed) - sum(right.needed) },
    { value: "owned-desc", label: "Owned · Highest", compare: (left, right) => sum(right.owned) - sum(left.owned) },
    { value: "owned-asc", label: "Owned · Lowest", compare: (left, right) => sum(left.owned) - sum(right.owned) },
  ];
  const kinds = [...new Set(data.inventoryItems.map((item) => materialKindLabel(item.kind)))].sort(compareText);
  const filterOptions: ReadonlyArray<CollectionFilterOption<ApiInventoryItem>> = kinds.map((label) => ({ value: `kind:${label}`, label, group: "Material type", matches: (item) => materialKindLabel(item.kind) === label }));
  const collection = useCollection(data.inventoryItems, { searchText: (item) => `${materialName(item)} ${materialKindLabel(item.kind)} ${item.kind}`, sortOptions, filterOptions, defaultSort: "name-asc" });
  const save = async (item: ApiInventoryItem, amounts: readonly number[]): Promise<void> => {
    try {
      await client.send("PUT", `/api/inventory/${item.materialId}`, { amounts });
      await refresh();
      setNotice(`${item.name} inventory saved.`);
    } catch { setNotice("Inventory could not be saved."); }
  };
  return <div className="data-page">
    <PageHeader eyebrow="Shared inventory" title="Materials needed by active plans" />
    <p className="page-note">Need is derived from targets. Owned balances are shared and consumed by queue order with 3:1 upward crafting. EXP balances are entered as points.</p>
    <CollectionRegion label="Inventory" model={collection} surface="inventory">
      <div className="inventory-grid">{collection.items.map((item) => <article key={item.materialId}>
        <MaterialAssetImage src={item.imageUrl} materialId={item.materialId} />
        <div><h2>{materialName(item)}</h2><small>{materialKindLabel(item.kind)}</small></div>
        <InventoryAmounts key={`${item.materialId}:${item.owned.join(",")}`} item={item} onSave={(amounts) => save(item, amounts)} />
        <div className="need"><span>Still needed</span><strong>{formatNumber(sum(item.needed))}{(item.kind === "experience" || item.kind === "weapon-xp") && " XP"}</strong></div>
      </article>)}</div>
    </CollectionRegion>
    <p className="notice" aria-live="polite">{notice}</p>
  </div>;
}
function InventoryAmounts({ item, onSave }: { item: ApiInventoryItem; onSave: (amounts: readonly number[]) => Promise<void> }) {
  const tierCount = Math.max(1, item.owned.length, item.needed.length);
  const [values, setValues] = useState(() => Array.from({ length: tierCount }, (_, index) => String(item.owned[index] ?? 0)));
  const update = (index: number, value: string): readonly number[] => {
    const next = values.map((entry, entryIndex) => entryIndex === index ? value : entry);
    setValues(next);
    return next.map((entry) => Math.max(0, Math.floor(Number(entry) || 0)));
  };
  return <div className="inventory-levels">{values.map((value, index) => <label key={index}>{tierCount === 1 ? "Owned" : `Tier ${index + 1}`}<input aria-label={tierCount === 1 ? `${materialName(item)} owned` : `${materialName(item)} tier ${index + 1} owned`} type="number" min="0" step="1" value={value} onChange={(event) => { update(index, event.currentTarget.value); }} onBlur={(event) => { void onSave(update(index, event.currentTarget.value)); }} /></label>)}</div>;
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
    <CollectionRegion label={label} model={collection} surface="rates" bodyClassName="rate-table-wrap"><table><thead><tr><th>Activity</th><th>Tier</th><th>Runs sampled</th><th>Resin</th><th>Captured mean</th><th>Observed range</th></tr></thead><tbody>{collection.items.map(({ row, value }) => { const grades = Array.isArray(value.grades) ? value.grades as Array<Record<string, unknown>> : []; const boss = typeof value.bossMaterial === "object" && value.bossMaterial ? value.bossMaterial as Record<string, unknown> : null; const weekly = typeof value.weeklyMaterial === "object" && value.weeklyMaterial ? value.weeklyMaterial as Record<string, unknown> : null; const mean = grades.length ? grades.map((grade) => `T${printable(grade.grade)} ${printable(grade.mean)}`).join(" · ") : boss ? `${printable(boss.mean)} boss · ${printable(value.gemEquivalentMean)} gem eq.` : weekly ? `${printable(weekly.mean)} weekly · ${printable(value.gemEquivalentMean)} gem eq.` : "—"; const range = grades.length ? grades.map((grade) => `${printable(grade.min)}–${printable(grade.max)}`).join(" · ") : boss ? `${printable(boss.min)}–${printable(boss.max)}` : weekly?.min == null ? "unavailable" : `${printable(weekly.min)}–${printable(weekly.max)}`; return <tr key={`${row.family}-${row.key}`}><td>{activityLabel(row.family)}</td><td>{row.family === "eliteBoss" ? `WL ${row.key}` : row.family === "weeklyBoss" ? `AR ${row.key}` : `DL ${row.key}`}</td><td>{printable(value.sampleRuns)}</td><td>{printable(value.resinCost ?? value.standardResinCost)}</td><td>{mean}</td><td>{range}</td></tr>; })}</tbody></table></CollectionRegion>
  </div>;
}
function SettingsPage({ data, client, setNotice, refresh, notice }: { data: BootstrapResponse; client: Api; setNotice: (value: string) => void; refresh: () => Promise<void>; notice: string }) {
  const { settings } = data;
  const otherProviders = data.dataStatus.providers.filter((p) => p.provider !== "lunaris");
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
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
  };
  return <div className="data-page">
    <PageHeader eyebrow="Account" title="Settings" />
    <MasterSyncPanel client={client} zone={settings.displayTimeZone} onUpdated={refresh} />
    <h2 className="settings-subtitle">Forecast configuration</h2>
    <form className="settings-form" onSubmit={(event) => { void save(event); }}>
      <label>Adventure Rank<input name="adventureRank" type="number" min="1" max="60" defaultValue={settings.adventureRank} /></label>
      <label>World Level<select name="worldLevel" defaultValue={settings.worldLevel}>{Array.from({ length: 12 }, (_, level) => <option key={level} value={level}>{level}{level >= 9 ? " · not configured" : ""}</option>)}</select></label>
      <label>Server region<select name="serverRegion" defaultValue={settings.serverRegion}>{["Asia", "America", "Europe", "TW_HK_MO"].map((region) => <option key={region}>{region}</option>)}</select></label>
      <label>Server timezone<input name="serverTimeZone" defaultValue={settings.serverTimeZone} /></label>
      <label>Display timezone<input name="displayTimeZone" defaultValue={settings.displayTimeZone} /></label>
      <label>Resin budget / day<input name="resinPerDay" type="number" min="0" max="360" defaultValue={settings.resinPerDay} /></label>
      <label>Resin cap<input name="resinCap" type="number" min="160" max="200" defaultValue={settings.resinCap} /></label>
      <label>Weekly discounted claims<input name="weeklyDiscountedClaims" type="number" min="0" max="3" defaultValue={settings.weeklyDiscountedClaims} /></label>
      <label>Discounts remaining<input name="remainingDiscountedClaims" type="number" min="0" max="3" defaultValue={settings.remainingDiscountedClaims} /></label>
      <label>Enka UID<input name="enkaUid" inputMode="numeric" defaultValue={settings.enkaUid ?? ""} /></label>
      <button className="gold">Save settings</button>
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
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { client.get<ReadonlyArray<CatalogResponse["characters"][number]>>("/api/catalog/characters").then(setRows).catch(() => setMessage("Catalog could not be loaded.")); }, [client]);
  const visibleRows = catalogCharacters(rows);
  const missing = visibleRows.filter((row) => !planStatuses.has(row.id));
  const collection = useCollection(missing, {
    searchText: (row) => `${row.name} ${releaseLabel(row)}`, sortOptions: catalogSort, filterOptions: catalogFilters,
    defaultSort: "version-desc", defaultFilters: catalogFilters.map((option) => option.value),
  });
  const add = async (wishlist: boolean): Promise<void> => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await createCharacterPlan(client, selected, wishlist);
      await onDone(wishlist ? "Character saved to Wishlist." : "Character plan added.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Character could not be added."); setBusy(false); }
  };
  return <form onSubmit={(event) => { event.preventDefault(); void add(false); }}>
    <p className="catalog-summary" aria-live="polite">{missing.length} of {visibleRows.length} catalog characters are not in your plans.</p>
    <CollectionRegion label="Character catalog" model={collection} surface="catalog"><div className="catalog-list" role="listbox" aria-label="Character catalog">{collection.items.map((row) => <button type="button" role="option" aria-selected={selected === row.id} key={row.id} onClick={() => setSelected(row.id)}><img src={row.assetUrl ?? ""} alt="" /><span><strong>{row.name}</strong><small>{releaseLabel(row)}{row.releaseState === "prerelease" && " · data may change"}</small></span>{selected === row.id && <Check />}</button>)}</div></CollectionRegion>
    {missing.length === 0 && rows.length > 0 && <p>Every catalog character already has a plan.</p>}
    <p className="form-message">{message}</p>
    <div className="dialog-actions"><button className="primary" disabled={!selected || busy}>Add plan</button><button type="button" className="subtle-button" disabled={!selected || busy} onClick={() => { void add(true); }}>Save to Wishlist</button></div>
  </form>;
}
type ComparisonField = Readonly<{ name: string; value: number; min: number; max: number }>;
type ComparisonRow = Readonly<{ label: string; current: ComparisonField; target: ComparisonField }>;

function ProgressSelect({ name, value, min, max, label }: ComparisonField & { label?: string }) {
  return <select name={name} defaultValue={value} aria-label={label}>
    {Array.from({ length: max - min + 1 }, (_, index) => {
      const option = min + index;
      return <option key={option} value={option}>{option}</option>;
    })}
  </select>;
}

function ProgressComparisonTable({ label, rows }: { label: string; rows: ReadonlyArray<ComparisonRow> }) {
  return <table className="comparison-table" aria-label={label}>
    <thead><tr><th scope="col">Progress</th><th scope="col">Current</th><th className="comparison-direction" aria-label="Changes to" /><th scope="col">Target</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.label}>
      <th scope="row">{row.label}</th>
      <td><label><span className="comparison-mobile-label">Current</span><ProgressSelect {...row.current} label={`Current ${row.label.toLowerCase()}`} /></label></td>
      <td className="comparison-direction" aria-hidden="true"><ArrowRight /></td>
      <td><label><span className="comparison-mobile-label">Target</span><ProgressSelect {...row.target} label={`Target ${row.label.toLowerCase()}`} /></label></td>
    </tr>)}</tbody>
  </table>;
}

function PlanForm({ plan, client, onDone }: { plan: ApiQueueItem; client: Api; onDone: () => Promise<void> }) {
  const [weapons, setWeapons] = useState<CatalogResponse["weapons"]>([]);
  const [characters, setCharacters] = useState<CatalogResponse["characters"]>([]);
  const [weaponId, setWeaponId] = useState(plan.weapon?.weaponId ?? "");
  const [characterId, setCharacterId] = useState(plan.characterId);
  const [message, setMessage] = useState("");
  useEffect(() => { client.get<ReadonlyArray<CatalogResponse["weapons"][number]>>("/api/catalog/weapons").then(setWeapons).catch(() => setMessage("Weapon catalog unavailable.")); }, [client]);
  useEffect(() => { client.get<ReadonlyArray<CatalogResponse["characters"][number]>>("/api/catalog/characters").then(setCharacters).catch(() => setMessage("Character catalog unavailable.")); }, [client]);
  const selectedTraveler = parseTravelerProfileId(plan.characterId);
  const travelerAvatarId = selectedTraveler?.avatarId ?? (isGenericTravelerId(plan.characterId) ? (plan.imageUrl?.includes("PlayerGirl") ? "10000007" : "10000005") : null);
  const travelerOptions = travelerAvatarId === null ? [] : characters.filter((character) => parseTravelerProfileId(character.id)?.avatarId === travelerAvatarId && character.releaseState === "released" && character.source.placeholder !== true);
  const weaponChoices = planWeaponChoices(weapons, characterId);
  const savedWeapon = plan.weapon && !weapons.some((weapon) => weapon.id === plan.weapon?.weaponId) ? plan.weapon : null;
  const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const current = { level: Number(formValue(form, "currentLevel")), ascension: Number(formValue(form, "currentAscension")), talents: [Number(formValue(form, "currentNormal")), Number(formValue(form, "currentSkill")), Number(formValue(form, "currentBurst"))] as [number, number, number] };
    const target = { level: Number(formValue(form, "targetLevel")), ascension: Number(formValue(form, "targetAscension")), talents: [Number(formValue(form, "targetNormal")), Number(formValue(form, "targetSkill")), Number(formValue(form, "targetBurst"))] as [number, number, number] };
    const weapon = weaponId ? { ...(plan.weapon ? { instanceId: plan.weapon.instanceId } : {}), weaponId, currentLevel: Number(formValue(form, "weaponCurrentLevel")), currentAscension: Number(formValue(form, "weaponCurrentAscension")), targetLevel: Number(formValue(form, "weaponTargetLevel")), targetAscension: Number(formValue(form, "weaponTargetAscension")), refinement: Number(formValue(form, "refinement")) } : undefined;
    try {
      await client.send("PATCH", `/api/character-plans/${plan.id}`, { ...(travelerAvatarId === null ? {} : { characterId }), priority: formValue(form, "priority"), roleLabel: formValue(form, "roleLabel"), current, target, ...(weapon ? { weapon } : plan.weapon ? { targetWeaponInstanceId: null } : {}) });
      await onDone();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Plan could not be saved."); }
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
      <img src={plan.imageUrl ?? ""} alt={`${plan.name} portrait`} />
      <div className="plan-editor-intro"><span>Development plan</span><h3>{plan.name}</h3><p>Set the progress you own now and the build you want to reach.</p><div className="badge-row"><span className={`tag ${plan.priority.toLowerCase()}`}>{plan.priority}</span><span className={`source-badge ${plan.releaseState}`}>{sourceLabel(plan)}</span></div></div>
      <div className="plan-editor-settings">{travelerAvatarId !== null && <label>Traveler element<select aria-label="Traveler element" value={characterId} onChange={(event) => setCharacterId(event.currentTarget.value)}>{isGenericTravelerId(characterId) && <option value={characterId}>Choose an element</option>}{travelerOptions.map((character) => <option key={character.id} value={character.id}>{parseTravelerProfileId(character.id)?.label ?? character.name}</option>)}</select></label>}<label>Priority<select name="priority" defaultValue={plan.priority}>{["Must", "Next", "Later"].map((value) => <option key={value}>{value}</option>)}</select></label><label>Role label<input name="roleLabel" defaultValue={plan.roleLabel === "Wishlist" ? "" : plan.roleLabel ?? ""} /></label></div>
    </section>
    <section className="plan-editor-section"><div className="plan-editor-section-heading"><div><span>Character progression</span><h3>Current <ArrowRight aria-hidden="true" /> Target</h3></div><p>Base talent levels exclude constellation bonuses.</p></div><ProgressComparisonTable label="Character progress comparison" rows={characterRows} /></section>
    <section className="plan-editor-section weapon-editor" aria-label="Weapon progression">
      <div className="plan-editor-section-heading"><div><span>Equipped weapon</span><h3>Weapon progression</h3></div></div>
      <div className="weapon-editor-settings">
        <label>Owned / planned weapon
          <select name="weaponId" value={weaponId} onChange={(event) => setWeaponId(event.currentTarget.value)}>
            {weaponChoices.signature && <option value={weaponChoices.signature.id}>
              {weaponChoices.signature.name} · {weaponChoices.signature.rarity}-star · Signature
              {weaponChoices.signature.source.channel === "prerelease" && " · Prerelease"}
            </option>}
            {weaponChoices.prerelease.length > 0 && <optgroup label="Prerelease">
              {weaponChoices.prerelease.map((weapon) => <option key={weapon.id} value={weapon.id}>{weapon.name} · {weapon.rarity}-star · Prerelease</option>)}
            </optgroup>}
            <option value="">No weapon</option>
            {savedWeapon && <option value={savedWeapon.weaponId}>{savedWeapon.name} · {savedWeapon.rarity}-star</option>}
            {weaponChoices.other.length > 0 && <optgroup label="Other weapons">
              {weaponChoices.other.map((weapon) => <option key={weapon.id} value={weapon.id}>{weapon.name} · {weapon.rarity}-star</option>)}
            </optgroup>}
          </select>
        </label>
        <label>Refinement<ProgressSelect name="refinement" min={1} max={5} value={plan.weapon?.refinement ?? 1} /></label>
      </div>
      <ProgressComparisonTable label="Weapon progress comparison" rows={weaponRows} />
    </section>
    <p className="form-message" aria-live="polite">{message}</p>
    <div className="dialog-actions plan-editor-actions"><span>Saving recalculates shared inventory, Resin, and queue dates.</span><button className="gold">Save progress and target</button></div>
  </form>;
}
function EnkaForm({ client, defaultUid, onDone, done }: { done: string[]; client: Api; defaultUid: string; onDone: () => Promise<void> }) { const [uid, setUid] = useState(defaultUid); const [preview, setPreview] = useState<EnkaPreview | null>(null); const [selectedPlans, setSelectedPlans] = useState<string[]>([]); const [selectedCharacters, setSelectedCharacters] = useState<string[]>([]); const [message, setMessage] = useState(""); const load = async (): Promise<void> => { try { const result = await client.send<EnkaPreview>("POST", "/api/import/enka/preview", { uid }); setPreview(result); setSelectedPlans([]); setSelectedCharacters([]); if (!result.showcaseOpen) setMessage("This profile showcase is closed."); } catch (error) { setMessage(error instanceof Error ? error.message : "Enka preview failed."); } }; const toggle = (character: EnkaPreview["characters"][number]): void => { if (character.planId) setSelectedPlans((values) => values.includes(character.planId!) ? values.filter((id) => id !== character.planId) : [...values, character.planId!]); else setSelectedCharacters((values) => values.includes(character.characterId) ? values.filter((id) => id !== character.characterId) : [...values, character.characterId]); }; const apply = async (): Promise<void> => { if (!preview) return; try { await client.send("POST", "/api/import/enka/apply", { previewId: preview.previewId, selectedPlanIds: selectedPlans, selectedCharacterIds: selectedCharacters }); await onDone(); } catch (error) { setMessage(error instanceof Error ? error.message : "Enka import failed."); } }; return <div><label>Public showcase UID<input inputMode="numeric" value={uid} onChange={(event) => setUid(event.target.value)} /></label>{!preview ? <button className="gold" disabled={!/^\d+$/.test(uid)} onClick={() => { void load(); }}>Preview showcase</button> : <fieldset className="enka-preview"><legend>Select updates explicitly</legend>{preview.characters.map((character) => { const completed = done.includes(character.planId ?? ""); const selected = character.planId ? selectedPlans.includes(character.planId) : selectedCharacters.includes(character.characterId); return <label key={character.characterId}><input type="checkbox" checked={selected} disabled={completed} onChange={() => toggle(character)} /><span><strong>{character.name ?? character.characterId}</strong><small>{completed ? "Done · Reopen to import" : character.planId ? "Existing manual plan — current progress only" : "New showcase plan"} · Lv. {character.level} · {character.talents.join("/")}</small></span></label>; })}{preview.reviewBlockedCharacterIds.length > 0 && <p>Talent order needs review for: {preview.reviewBlockedCharacterIds.join(", ")}</p>}<button className="gold" onClick={() => { void apply(); }}>Apply selected</button></fieldset>}<p className="form-message">{message}</p></div>; }
function Dialog({ title, children, variant, onClose }: { title: string; children: ReactNode; variant: "standard" | "wide"; onClose: () => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") { onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? []).filter((element) => !element.hidden && element.getAttribute("aria-hidden") !== "true");
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.removeEventListener("keydown", handleKey); previous?.focus(); };
  }, [onClose]);
  return createPortal(<div className="modal-backdrop" onMouseDown={onClose}><section ref={dialogRef} className={`dialog${variant === "wide" ? " dialog-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} onMouseDown={(event) => event.stopPropagation()}><header><h2 id={titleId}>{title}</h2><button ref={closeRef} aria-label="Close dialog" onClick={onClose}><X /></button></header>{children}</section></div>, document.body);
}
