import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import {
  Archive, ArrowDown, ArrowRight, ArrowUp, Backpack, CalendarBlank, CaretDown, ChartBar, Check,
  Compass, Diamond, GearSix, House, List, MagnifyingGlass, Plus, ShieldChevron, Sparkle,
  Sword, UserPlus, UsersThree, WarningCircle, X,
} from "@phosphor-icons/react";

import type { ApiInventoryItem, ApiQueueItem, BootstrapResponse, BulkPlanCreationResponse, CatalogResponse } from "./shared/api";
import { CRYO_TRAVELER_CHARACTER_ID, isGenericTravelerId, parseTravelerProfileId } from "./shared/traveler";
import { CollectionRegion } from "./CollectionControls";
import { useCollection, type CollectionFilterOption, type CollectionSortOption } from "./useCollection";

type Tab = "Dashboard" | "Characters" | "Planner" | "Inventory" | "Domains" | "Bosses" | "Progress" | "Settings";
type DialogState = { kind: "none" } | { kind: "add" } | { kind: "enka" } | { kind: "plan"; plan: ApiQueueItem };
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
const nav: ReadonlyArray<readonly [Tab, typeof House]> = [["Dashboard", House], ["Characters", UsersThree], ["Planner", CalendarBlank], ["Inventory", Backpack], ["Domains", Compass], ["Bosses", Sword], ["Progress", ChartBar], ["Settings", GearSix]];
const sum = (amounts: readonly number[]): number => amounts.reduce((total, amount) => total + amount, 0);
const formatNumber = (value: number): string => value.toLocaleString("en-US");
const formatDate = (value: string, timeZone: string, fallback = "Blocked"): string => value ? new Intl.DateTimeFormat("en", { timeZone, month: "short", day: "numeric", year: "numeric" }).format(new Date(`${value}T12:00:00Z`)) : fallback;
const formValue = (form: FormData, name: string): string => { const value = form.get(name); return typeof value === "string" ? value : ""; };
function releaseLabel(character: Pick<ApiQueueItem, "releaseState" | "version" | "releaseVersion">): string {
  if (character.releaseState === "prerelease") return `Prerelease · v${character.version}`;
  const label = character.releaseState === "archived" ? "Archived" : "Released";
  return character.releaseVersion ? `${label} · v${character.releaseVersion}` : label;
}
const sourceLabel = (plan: ApiQueueItem): string => {
  const label = releaseLabel(plan);
  return plan.releaseState === "released" && plan.source.placeholder ? `${label} · Placeholder data` : label;
};
const materialName = (item: ApiInventoryItem): string => item.kind === "experience" ? "Character EXP points" : item.kind === "weapon-xp" ? "Weapon EXP points" : item.name;
const materialAssetFallback = (src: string | null): string | null => {
  const icon = src?.match(/\/(UI_ItemIcon_[A-Za-z0-9_]+)\.(?:png|webp)(?:\?.*)?$/)?.[1];
  return icon ? `https://static.nanoka.cc/assets/gi/${icon}.webp` : null;
};
function MaterialAssetImage({ src }: { src: string | null }) {
  const fallback = materialAssetFallback(src);
  return <img src={src ?? ""} alt="" onError={(event) => {
    if (fallback === null || event.currentTarget.src === fallback) return;
    event.currentTarget.src = fallback;
  }} />;
}
const humanizeBlocker = (blocker: string, inventory: ReadonlyArray<ApiInventoryItem>): string => {
  if (/^missing-canonical-requirements: character \S+$/.test(blocker)) return "The active provider has no verified progression data for this character. Archive it or set its target to current; the planner will not guess costs.";
  if (/^missing-canonical-requirements: weapon \S+$/.test(blocker)) return "The active provider has no verified progression data for the selected weapon. Choose a verified weapon or set its target to current; the planner will not guess costs.";
  if (blocker.startsWith("prerelease-unverified:")) return "Prerelease requirements are not verified yet; data may change.";
  const missingSource = blocker.match(/^missing-canonical-source: material (\S+)$/);
  if (missingSource) {
    const materialId = missingSource[1] ?? "material";
    const item = inventory.find((row) => row.materialId === materialId);
    return `A farming source is not verified for ${item ? materialName(item) : materialId.replaceAll("-", " ")}.`;
  }
  const obtain = blocker.match(/^Obtain ([\d.]+) (\S+) outside resin farming$/);
  if (obtain) {
    const rawAmount = obtain[1] ?? "";
    const materialId = obtain[2] ?? "";
    const item = inventory.find((row) => row.materialId === materialId);
    const amount = Number(rawAmount);
    return `Obtain ${Number.isFinite(amount) ? formatNumber(amount) : rawAmount} ${item ? materialName(item) : materialId.replaceAll("-", " ")} outside Resin activities`;
  }
  return inventory.reduce((text, item) => text.replaceAll(item.materialId, materialName(item)), blocker);
};

function Icon({ icon: Component }: { icon: typeof House }) { return <Component size={21} weight="duotone" aria-hidden="true" />; }

const compareText = (left: string, right: string): number => left.localeCompare(right, "en", { numeric: true, sensitivity: "base" });
const versionParts = (version: string): ReadonlyArray<number> => version.match(/\d+/g)?.map(Number) ?? [];
const compareVersion = (left: string, right: string): number => {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const compared = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (compared !== 0) return compared;
  }
  return 0;
};
type ReleaseVersion = Pick<ApiQueueItem, "releaseVersion">;
const compareReleaseVersion = (left: ReleaseVersion, right: ReleaseVersion, direction: 1 | -1): number => {
  const leftVersion = left.releaseVersion ?? "";
  const rightVersion = right.releaseVersion ?? "";
  if (leftVersion === rightVersion) return 0;
  if (!leftVersion) return 1;
  if (!rightVersion) return -1;
  return direction * compareVersion(leftVersion, rightVersion);
};
const releaseSortOptions: ReadonlyArray<CollectionSortOption<ReleaseVersion>> = [
  { value: "version-desc", label: "Release version · Newest", compare: (left, right) => compareReleaseVersion(left, right, -1) },
  { value: "version-asc", label: "Release version · Oldest", compare: (left, right) => compareReleaseVersion(left, right, 1) },
];
const planProgress = (plan: ApiQueueItem): number => (plan.current.level + sum(plan.current.talents)) / Math.max(1, plan.target.level + sum(plan.target.talents));
const planSearchText = (plan: ApiQueueItem): string => [plan.name, plan.roleLabel, plan.priority, plan.weapon?.name, releaseLabel(plan), ...plan.estimate.blockers].filter(Boolean).join(" ");
const planSortOptions: ReadonlyArray<CollectionSortOption<ApiQueueItem>> = [
  // The bootstrap response already follows the scheduler's queue order.
  { value: "queue", label: "Queue order", compare: () => 0 },
  { value: "name-asc", label: "Name · A to Z", compare: (left, right) => compareText(left.name, right.name) },
  { value: "name-desc", label: "Name · Z to A", compare: (left, right) => compareText(right.name, left.name) },
  ...releaseSortOptions,
  { value: "resin-asc", label: "Remaining Resin · Lowest", compare: (left, right) => left.estimate.expectedResin - right.estimate.expectedResin },
  { value: "resin-desc", label: "Remaining Resin · Highest", compare: (left, right) => right.estimate.expectedResin - left.estimate.expectedResin },
  { value: "level-desc", label: "Current level · Highest", compare: (left, right) => right.current.level - left.current.level },
  { value: "level-asc", label: "Current level · Lowest", compare: (left, right) => left.current.level - right.current.level },
  { value: "progress-desc", label: "Progress · Highest", compare: (left, right) => planProgress(right) - planProgress(left) },
  { value: "progress-asc", label: "Progress · Lowest", compare: (left, right) => planProgress(left) - planProgress(right) },
];
function planFilterOptions(plans: ReadonlyArray<ApiQueueItem>): ReadonlyArray<CollectionFilterOption<ApiQueueItem>> {
  const roles = [...new Set(plans.map((plan) => plan.roleLabel?.trim()).filter((role): role is string => Boolean(role)))].sort(compareText);
  return [
    ...(["Must", "Next", "Later"] as const).map((priority) => ({ value: `priority:${priority}`, label: priority, group: "Intent", matches: (plan: ApiQueueItem) => plan.priority === priority })),
    ...roles.map((role) => ({ value: `role:${role}`, label: role, group: "Role tags", matches: (plan: ApiQueueItem) => plan.roleLabel === role })),
    { value: "release:released", label: "Released", group: "Release state", matches: (plan) => plan.releaseState === "released" },
    { value: "release:prerelease", label: "Prerelease", group: "Release state", matches: (plan) => plan.releaseState === "prerelease" },
    { value: "state:blocked", label: "Blocked", group: "Planning state", matches: (plan) => plan.estimate.blockers.length > 0 },
    { value: "state:complete", label: "Complete", group: "Planning state", matches: (plan) => plan.estimate.blockers.length === 0 && plan.estimate.expectedResin === 0 },
    { value: "state:missing-weapon", label: "Missing weapon", group: "Planning state", matches: (plan) => plan.weapon === null },
    { value: "state:changed", label: "Requirements changed", group: "Planning state", matches: (plan) => Boolean(plan.changeMarker) },
  ];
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
  const compactNavigation = useMediaQuery("(max-width: 860px)");
  const [dialog, setDialog] = useState<DialogState>({ kind: "none" });
  const [notice, setNotice] = useState("");
  const refresh = async (): Promise<void> => { setData(await client.getBootstrap()); };
  useEffect(() => { if (initialData) return; client.getBootstrap().then(setData).catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "Unable to load your planner")); }, [client, initialData]);
  if (loadError) return <main className="state-card" aria-label="Resin Runway"><WarningCircle size={38} /><h1>Planner unavailable</h1><p>{loadError}</p><button onClick={() => window.location.reload()}>Try again</button></main>;
  if (!data) return <main className="state-card" aria-label="Resin Runway"><Sparkle size={38} /><h1>Loading your runway</h1><p>Checking your plans and captured rates.</p></main>;
  const activeNavIndex = nav.findIndex(([label]) => label === tab);
  const pageTransitionsSupported = typeof document !== "undefined" && typeof (document as PageTransitionDocument).startViewTransition === "function";
  const mutate = async (operation: () => Promise<unknown>, success: string): Promise<boolean> => { try { await operation(); await refresh(); setNotice(success); return true; } catch (error) { setNotice(error instanceof Error ? error.message : "That change could not be saved."); return false; } };
  const openTab = (next: Tab): void => {
    if (next === tab) { setDrawer(false); return; }
    const changePage = (): void => { setTab(next); setDrawer(false); };
    const prefersReducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const transitionDocument = document as PageTransitionDocument;
    if (prefersReducedMotion || typeof transitionDocument.startViewTransition !== "function") { changePage(); return; }
    transitionDocument.startViewTransition(() => { flushSync(changePage); });
  };
  return <>
  <main className="app-shell" aria-label="Resin Runway" inert={dialog.kind !== "none" ? true : undefined} aria-hidden={dialog.kind !== "none" ? true : undefined}>
    <header className="topbar">
      <button className="round-button mobile-nav" aria-label="Open navigation" onClick={() => setDrawer(true)}><List /></button>
      <div className="brand"><img src="/assets/resin-runway-mark.webp" alt="" /><strong>Resin Runway</strong></div>
      <div className="top-meta"><CalendarBlank /><span>{new Intl.DateTimeFormat("en", { timeZone: data.settings.displayTimeZone, dateStyle: "long" }).format(new Date())}</span><i /><WorldLevelPicker value={data.settings.worldLevel} onChange={(worldLevel) => { void mutate(() => client.send("PATCH", "/api/settings", { worldLevel }), `World Level ${worldLevel} saved.`); }} /></div>
    </header>
    <aside className={`sidebar${drawer ? " is-open" : ""}`} inert={compactNavigation && !drawer ? true : undefined} aria-hidden={compactNavigation && !drawer ? true : undefined}>
      <button className="drawer-close" aria-label="Close navigation" onClick={() => setDrawer(false)}><X /></button>
      <nav aria-label="Primary navigation" style={{ "--active-nav-index": activeNavIndex } as CSSProperties}>{nav.map(([label, icon]) => <button key={label} className={tab === label ? "active" : ""} aria-current={tab === label ? "page" : undefined} onClick={() => openTab(label)}><Icon icon={icon} />{label}</button>)}</nav>
      <img className="sidebar-compass" src="/assets/resin-runway-mark.webp" alt="" />
    </aside>
    <section className={`content${tab === "Dashboard" ? " dashboard-content" : ""}`}>
      <div className={`view-transition${pageTransitionsSupported ? "" : " view-transition-fallback"}`} key={tab}>{tab === "Dashboard" ? <Dashboard data={data} notice={notice} onAdd={() => setDialog({ kind: "add" })} onEdit={(plan) => setDialog({ kind: "plan", plan })} onMutate={mutate} client={client} /> : <Page tab={tab} data={data} client={client} notice={notice} setNotice={setNotice} refresh={refresh} onEnka={() => setDialog({ kind: "enka" })} onEdit={(plan) => setDialog({ kind: "plan", plan })} />}</div>
    </section>
  </main>
  {dialog.kind !== "none" && <Dialog title={dialog.kind === "add" ? "Add character" : dialog.kind === "enka" ? "Import Enka showcase" : `Edit ${dialog.plan.name}`} variant={dialog.kind === "plan" ? "wide" : "standard"} onClose={() => setDialog({ kind: "none" })}>
      {dialog.kind === "add" ? <AddPlanForm client={client} existingCharacterIds={data.queue.map((plan) => plan.characterId)} onDone={async (message) => { await refresh(); setDialog({ kind: "none" }); setNotice(message); }} /> : dialog.kind === "enka" ? <EnkaForm client={client} defaultUid={data.settings.enkaUid ?? ""} onDone={async () => { await refresh(); setDialog({ kind: "none" }); setNotice("Selected showcase progress imported."); }} /> : <PlanForm plan={dialog.plan} client={client} onDone={async () => { await refresh(); setDialog({ kind: "none" }); setNotice("Progress and target updated."); }} />}
    </Dialog>}
  </>;
}

function Dashboard({ data, notice, onAdd, onEdit, onMutate, client }: { data: BootstrapResponse; notice: string; onAdd: () => void; onEdit: (plan: ApiQueueItem) => void; onMutate: (operation: () => Promise<unknown>, success: string) => Promise<boolean>; client: Api }) {
  const collection = useCollection(data.queue, { searchText: planSearchText, sortOptions: planSortOptions, filterOptions: planFilterOptions(data.queue), defaultSort: "queue" });
  const reorderEnabled = collection.sortValue === "queue" && collection.query.trim() === "" && collection.activeFilterValues.length === 0;
  const move = (index: number, direction: -1 | 1): void => {
    const target = index + direction;
    if (target < 0 || target >= data.queue.length) return;
    const ids = data.queue.map((plan) => plan.id);
    const [moved] = ids.splice(index, 1);
    if (moved) ids.splice(target, 0, moved);
    void onMutate(() => client.send("PUT", "/api/queue", { mode: "manual", ids }), "Manual queue order saved.").then((saved) => {
      if (saved) collection.setPage(Math.floor(target / collection.pageSize) + 1);
    });
  };
  const legend = [
    ["Talent Books", data.inventoryItems.find((item) => item.kind === "talent-book")],
    ["Ascension Mats", data.inventoryItems.find((item) => item.kind === "local-specialty" || item.kind === "gem")],
    ["Weapon Mats", data.inventoryItems.find((item) => item.kind === "weapon-ascension")],
    ["Boss Drops", data.inventoryItems.find((item) => item.kind === "boss-drop" || item.kind === "weekly-drop")],
  ] as const;
  return <div className="dashboard-view">
    <div className="content-heading"><div><p><Sparkle /> Build priority</p><span>Recommended order: Must → Next → Later, then lowest expected Resin.</span></div><div className="action-row"><button className="primary" onClick={onAdd}><Plus /> Add character</button><button className="gold" disabled={!data.queue[0]} onClick={() => data.queue[0] && onEdit(data.queue[0])}>Update progress</button></div></div>
    <div className="dashboard-alerts">{data.settings.worldLevel >= 9 && <div className="warning-banner"><WarningCircle /> World Level {data.settings.worldLevel} rates not configured. WL9–11 remain inactive until a complete versioned set is activated.</div>}</div>
    <CollectionRegion label="Build queue" model={collection} surface="dashboard" emptyContent={data.queue.length === 0 ? <div className="empty-panel"><UserPlus size={36} /><h2>Build your first runway</h2><p>Add a released or prerelease character to start estimating.</p><button className="primary" onClick={onAdd}>Add character</button></div> : <div className="empty-results"><MagnifyingGlass size={28} /><strong>No matching plans</strong><span>Try another search or clear a filter.</span></div>}>
      <div className="queue-list" aria-label="Build queue">{collection.items.map((plan) => { const index = data.queue.findIndex((queued) => queued.id === plan.id); return <PlanCard key={plan.id} plan={plan} rank={index + 1} expanded={reorderEnabled && index === 0} inventory={data.inventoryItems} resinPerDay={data.settings.resinPerDay} displayTimeZone={data.settings.displayTimeZone} reorderEnabled={reorderEnabled} onEdit={() => onEdit(plan)} onUp={() => move(index, -1)} onDown={() => move(index, 1)} disableUp={index === 0} disableDown={index === data.queue.length - 1} />; })}</div>
    </CollectionRegion>
    <footer className="queue-footer"><img src="/assets/resin-runway-mark.webp" alt="" /><div className="queue-guidance"><strong>{data.queueMode === "manual" ? "Manual order active." : "Automatic recommendation active."}</strong><span>{notice || "Earlier characters receive shared inventory first. Use move controls to switch to manual order."}</span></div><div className="queue-legend">{legend.map(([label, item]) => item && <span key={label}><MaterialAssetImage src={item.imageUrl} /><small>{label}</small></span>)}</div><button onClick={() => { void onMutate(() => client.send("POST", "/api/queue/reset-recommendation"), "Automatic recommendation restored."); }}>Reset recommendation</button></footer>
  </div>;
}

function PlanCard({ plan, rank, expanded, inventory, resinPerDay, displayTimeZone, reorderEnabled, onEdit, onUp, onDown, disableUp, disableDown }: { plan: ApiQueueItem; rank: number; expanded: boolean; inventory: ReadonlyArray<ApiInventoryItem>; resinPerDay: number; displayTimeZone: string; reorderEnabled: boolean; onEdit: () => void; onUp: () => void; onDown: () => void; disableUp: boolean; disableDown: boolean }) {
  const materialIds = Object.entries(plan.estimate.allocationMissing).filter(([, values]) => values.some((value) => value > 0)).map(([id]) => id);
  const materialRows = materialIds.map((id) => inventory.find((row) => row.materialId === id)).filter((row): row is ApiInventoryItem => row !== undefined).slice(0, 7);
  const blocked = plan.estimate.blockers.length > 0;
  const resinDayEstimate = resinPerDay > 0
    ? `≈ ${Math.ceil(plan.estimate.expectedResin / resinPerDay)} Resin-budget days at ${formatNumber(resinPerDay)}/day`
    : "Set a daily Resin budget to estimate days";
  return <article className={expanded ? "hero-card" : "queue-card"}>
    {reorderEnabled ? <div className="move-controls"><button aria-label={`Move ${plan.name} up`} disabled={disableUp} onClick={onUp}><ArrowUp /></button><button aria-label={`Move ${plan.name} down`} disabled={disableDown} onClick={onDown}><ArrowDown /></button></div> : <div className="move-controls-placeholder" aria-hidden="true" />}
    <PlanIdentity plan={plan} rank={rank} />
    {expanded ? <>
      <div className="hero-progress">
        <ProgressMetric label="Level" current={plan.current.level} target={plan.target.level} />
        <ProgressMetric label="Ascension" current={plan.current.ascension} target={plan.target.ascension} visual="ascension" />
        <ProgressMetric label="Normal Attack" current={plan.current.talents[0]} target={plan.target.talents[0]} visual="talent" icon={Sword} />
        <ProgressMetric label="Skill" current={plan.current.talents[1]} target={plan.target.talents[1]} visual="talent" icon={Sparkle} />
        <ProgressMetric label="Burst" current={plan.current.talents[2]} target={plan.target.talents[2]} visual="talent" icon={ShieldChevron} />
        <div className="weapon-metric">{plan.weapon?.imageUrl && <img src={plan.weapon.imageUrl} alt="" />}<span>Weapon</span><strong>{plan.weapon?.name ?? "Not selected"}</strong><small>{plan.weapon ? `Lv. ${plan.weapon.currentLevel} → ${plan.weapon.targetLevel} · R${plan.weapon.refinement}` : "Add one in progress"}</small></div>
      </div>
      <div className="need-row"><section><p>Current to target</p><span>Shared inventory allocated to earlier plans first</span><div className="materials">{materialRows.map((item) => <MaterialChip key={item.materialId} item={item} missing={plan.estimate.allocationMissing[item.materialId] ?? []} />)}</div></section><section className="estimate"><p>Estimated Resin Needed</p><strong>{formatNumber(plan.estimate.expectedResin)}</strong><span className="resin-days">{resinDayEstimate}</span><span>Observed-yield bounds: {formatNumber(plan.estimate.bestResin)}–{formatNumber(plan.estimate.conservativeResin)}</span></section><section className="estimate"><p>Next character unlock</p><strong className="date-value">{blocked ? "Blocked" : formatDate(plan.estimate.completionDate, displayTimeZone)}</strong><span>{blocked ? humanizeBlocker(plan.estimate.blockers[0] ?? "Checklist incomplete", inventory) : `${Math.ceil(plan.estimate.expectedResin / Math.max(1, resinPerDay))} natural-resin days`}</span></section></div>
    </> : <div className="compact-progress"><ProgressMetric label="Level" current={plan.current.level} target={plan.target.level} /><ProgressMetric label="Ascension" current={plan.current.ascension} target={plan.target.ascension} /><ProgressMetric label="Normal" current={plan.current.talents[0]} target={plan.target.talents[0]} /><ProgressMetric label="Skill" current={plan.current.talents[1]} target={plan.target.talents[1]} /><ProgressMetric label="Burst" current={plan.current.talents[2]} target={plan.target.talents[2]} /><div className="weapon-inline"><span>Weapon</span><strong>{plan.weapon?.name ?? "None"}</strong><small>{plan.weapon ? `${plan.weapon.currentLevel} → ${plan.weapon.targetLevel}` : "—"}</small></div><div className="compact-resin"><span>Est. Resin</span><strong>{formatNumber(plan.estimate.expectedResin)}</strong></div><button className="icon-action" aria-label={`Edit ${plan.name}`} onClick={onEdit}><CaretDown /></button></div>}
  </article>;
}
function PlanIdentity({ plan, rank }: { plan: ApiQueueItem; rank: number }) { return <div className="plan-identity"><b className="rank">{rank}</b><img src={plan.imageUrl ?? ""} alt={`${plan.name} portrait`} /><div><h2>{plan.name}</h2><div className="badge-row"><span className={`tag ${plan.priority.toLowerCase()}`}>{plan.priority} · {plan.roleLabel ?? "Build plan"}</span><span className={`source-badge ${plan.releaseState}`}>{sourceLabel(plan)}</span>{plan.changeMarker && <span className="change-badge">Requirements changed</span>}</div></div></div>; }
function ProgressMetric({ label, current, target, visual = "bar", icon: MetricIcon }: { label: string; current: number; target: number; visual?: "bar" | "ascension" | "talent"; icon?: typeof House }) {
  const percent = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
  return <div className={`progress-metric ${visual}`}><span>{label}</span>{visual === "ascension" && <div className="ascension-marks" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <Diamond key={index} weight={index < current ? "fill" : "regular"} />)}</div>}{visual === "talent" && MetricIcon && <MetricIcon className="talent-icon" size={28} weight="duotone" aria-hidden="true" />}<strong>{current} <small>/ {target}</small></strong>{visual === "bar" && <i><b style={{ width: `${percent}%` }} /></i>}</div>;
}
function MaterialChip({ item, missing }: { item: ApiInventoryItem; missing: readonly number[] }) { return <div className="material"><MaterialAssetImage src={item.imageUrl} /><span>{materialName(item)}</span><strong>{formatNumber(sum(item.owned))} / {formatNumber(sum(missing))}</strong>{(item.kind === "experience" || item.kind === "weapon-xp") && <small>XP points</small>}</div>; }

function Page({ tab, data, client, notice, setNotice, refresh, onEnka, onEdit }: { tab: Exclude<Tab, "Dashboard">; data: BootstrapResponse; client: Api; notice: string; setNotice: (value: string) => void; refresh: () => Promise<void>; onEnka: () => void; onEdit: (plan: ApiQueueItem) => void }) {
  if (tab === "Characters") return <CharactersPage data={data} client={client} notice={notice} setNotice={setNotice} refresh={refresh} onEnka={onEnka} onEdit={onEdit} />;
  if (tab === "Planner") return <PlannerPage data={data} />;
  if (tab === "Inventory") return <InventoryPage data={data} client={client} setNotice={setNotice} refresh={refresh} notice={notice} />;
  if (tab === "Domains" || tab === "Bosses") return <RatesPage key={tab} data={data} kind={tab} />;
  if (tab === "Progress") return <ProgressPage data={data} />;
  return <SettingsPage data={data} client={client} setNotice={setNotice} refresh={refresh} notice={notice} />;
}
function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) { return <div className="page-header"><div><span>{eyebrow}</span><h1>{title}</h1></div>{children}</div>; }
const printable = (value: unknown, fallback = "—"): string => typeof value === "string" || typeof value === "number" ? String(value) : fallback;
function CharactersPage({ data, client, notice, setNotice, refresh, onEnka, onEdit }: { data: BootstrapResponse; client: Api; notice: string; setNotice: (value: string) => void; refresh: () => Promise<void>; onEnka: () => void; onEdit: (plan: ApiQueueItem) => void }) {
  const collection = useCollection(data.queue, { searchText: planSearchText, sortOptions: planSortOptions, filterOptions: planFilterOptions(data.queue), defaultSort: "queue" });
  const archive = async (plan: ApiQueueItem): Promise<void> => {
    if (!window.confirm(`Archive ${plan.name}'s plan?`)) return;
    try { await client.send("DELETE", `/api/character-plans/${plan.id}`); await refresh(); setNotice(`${plan.name} archived.`); }
    catch { setNotice("Plan could not be archived."); }
  };
  return <div className="data-page">
    <PageHeader eyebrow="Roster" title="Character plans"><button className="gold" onClick={onEnka}>Import Enka UID</button></PageHeader>
    <CollectionRegion label="Character plans" model={collection} surface="roster"><div className="character-grid">{collection.items.map((plan) => <article className="character-tile" key={plan.id}><img src={plan.imageUrl ?? ""} alt={`${plan.name} portrait`} /><div><h2>{plan.name}</h2><p>Lv. {plan.current.level} → {plan.target.level} · Talents {plan.current.talents.join("/")} → {plan.target.talents.join("/")}</p><span className={`source-badge ${plan.releaseState}`}>{sourceLabel(plan)}</span>{plan.source.placeholder && <small>Data may change; requirements not verified.</small>}</div><div className="tile-actions"><button onClick={() => onEdit(plan)}>Edit plan</button><button className="danger" onClick={() => { void archive(plan); }}><Archive /> Archive</button></div></article>)}</div></CollectionRegion>
    <p className="notice" aria-live="polite">{notice}</p>
  </div>;
}
function PlannerPage({ data }: { data: BootstrapResponse }) {
  const collection = useCollection(data.queue, { searchText: planSearchText, sortOptions: planSortOptions, filterOptions: planFilterOptions(data.queue), defaultSort: "queue" });
  return <div className="data-page"><PageHeader eyebrow="Calendar forecast" title="Strict queue timeline" /><CollectionRegion label="Planner timeline" model={collection} surface="planner"><div className="timeline">{collection.items.map((plan) => {
    const index = data.queue.findIndex((queued) => queued.id === plan.id);
    const conditional = data.queue.slice(0, index).some((queued) => queued.estimate.blockers.length > 0);
    const blocked = plan.estimate.blockers.length > 0;
    return <article key={plan.id}><b>{index + 1}</b><img src={plan.imageUrl ?? ""} alt="" /><div><h2>{plan.name}</h2><p>{conditional ? "Conditional start" : "Can start"} {formatDate(plan.estimate.canStartDate, data.settings.displayTimeZone)} · {blocked ? "Completion blocked by checklist" : `${conditional ? "Conditional completion" : "Complete"} ${formatDate(plan.estimate.completionDate, data.settings.displayTimeZone)}`}</p>{plan.estimate.blockers.map((blocker) => <span className="blocker" key={blocker}>{humanizeBlocker(blocker, data.inventoryItems)}</span>)}</div><strong>{formatNumber(plan.estimate.expectedResin)} Resin</strong></article>;
  })}</div></CollectionRegion><div className="summary-strip"><span>Resin-only queue total</span><strong>{formatNumber(data.estimates.expectedResin)} Resin</strong><span>Natural budget: {data.settings.resinPerDay}/day · later dates are conditional after any blocker</span></div></div>;
}
function InventoryPage({ data, client, setNotice, refresh, notice }: { data: BootstrapResponse; client: Api; setNotice: (value: string) => void; refresh: () => Promise<void>; notice: string }) {
  const sortOptions: ReadonlyArray<CollectionSortOption<ApiInventoryItem>> = [
    { value: "name-asc", label: "Material name · A to Z", compare: (left, right) => compareText(materialName(left), materialName(right)) },
    { value: "name-desc", label: "Material name · Z to A", compare: (left, right) => compareText(materialName(right), materialName(left)) },
    { value: "needed-desc", label: "Still needed · Highest", compare: (left, right) => sum(right.needed) - sum(left.needed) },
    { value: "needed-asc", label: "Still needed · Lowest", compare: (left, right) => sum(left.needed) - sum(right.needed) },
    { value: "owned-desc", label: "Owned · Highest", compare: (left, right) => sum(right.owned) - sum(left.owned) },
    { value: "owned-asc", label: "Owned · Lowest", compare: (left, right) => sum(left.owned) - sum(right.owned) },
  ];
  const kinds = [...new Set(data.inventoryItems.map((item) => item.kind))].sort(compareText);
  const filterOptions: ReadonlyArray<CollectionFilterOption<ApiInventoryItem>> = kinds.map((kind) => ({ value: `kind:${kind}`, label: kind.replaceAll("-", " "), group: "Material type", matches: (item) => item.kind === kind }));
  const collection = useCollection(data.inventoryItems, { searchText: (item) => `${materialName(item)} ${item.kind}`, sortOptions, filterOptions, defaultSort: "name-asc" });
  const save = async (item: ApiInventoryItem, amounts: readonly number[]): Promise<void> => {
    try {
      await client.send("PUT", `/api/inventory/${item.materialId}`, { amounts });
      await refresh();
      setNotice(`${item.name} inventory saved.`);
    } catch { setNotice("Inventory could not be saved."); }
  };
  return <div className="data-page"><PageHeader eyebrow="Shared inventory" title="Materials needed by active plans" /><p className="page-note">Need is derived from targets. Owned balances are shared and consumed by queue order with 3:1 upward crafting. EXP balances are entered as points.</p><CollectionRegion label="Inventory" model={collection} surface="inventory"><div className="inventory-grid">{collection.items.map((item) => <article key={item.materialId}><MaterialAssetImage src={item.imageUrl} /><div><h2>{materialName(item)}</h2><small>{item.kind === "experience" || item.kind === "weapon-xp" ? "raw progression units" : item.kind}</small></div><InventoryAmounts key={`${item.materialId}:${item.owned.join(",")}`} item={item} onSave={(amounts) => save(item, amounts)} /><div className="need"><span>Still needed</span><strong>{formatNumber(sum(item.needed))}{(item.kind === "experience" || item.kind === "weapon-xp") && " XP"}</strong></div></article>)}</div></CollectionRegion><p className="notice" aria-live="polite">{notice}</p></div>;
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
function ProgressPage({ data }: { data: BootstrapResponse }) {
  const collection = useCollection(data.queue, { searchText: planSearchText, sortOptions: planSortOptions, filterOptions: planFilterOptions(data.queue), defaultSort: "queue" });
  const total = data.queue.reduce((value, plan) => value + plan.estimate.expectedResin, 0);
  return <div className="data-page"><PageHeader eyebrow="Queue overview" title="Progress and blockers" /><div className="progress-summary"><article><span>Active plans</span><strong>{data.queue.length}</strong></article><article><span>Expected Resin</span><strong>{formatNumber(total)}</strong></article><article><span>Queue blockers</span><strong>{data.estimates.blockers.length}</strong></article></div><CollectionRegion label="Progress" model={collection} surface="progress"><div className="progress-list">{collection.items.map((plan) => { const current = plan.current.level + sum(plan.current.talents); const target = plan.target.level + sum(plan.target.talents); const percent = Math.round(current / target * 100); return <article className="progress-row" key={plan.id}><img src={plan.imageUrl ?? ""} alt="" /><div><h2>{plan.name}</h2><i><b style={{ width: `${percent}%` }} /></i><span>{percent}% progression score · {formatNumber(plan.estimate.expectedResin)} Resin remaining</span>{plan.estimate.blockers.map((blocker) => <small className="blocker" key={blocker}>{humanizeBlocker(blocker, data.inventoryItems)}</small>)}</div></article>; })}</div></CollectionRegion></div>;
}
function SettingsPage({ data, client, setNotice, refresh, notice }: { data: BootstrapResponse; client: Api; setNotice: (value: string) => void; refresh: () => Promise<void>; notice: string }) { const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => { event.preventDefault(); const form = new FormData(event.currentTarget); const body = { adventureRank: Number(formValue(form, "adventureRank")), worldLevel: Number(formValue(form, "worldLevel")), serverRegion: formValue(form, "serverRegion"), serverTimeZone: formValue(form, "serverTimeZone"), displayTimeZone: formValue(form, "displayTimeZone"), resinPerDay: Number(formValue(form, "resinPerDay")), resinCap: Number(formValue(form, "resinCap")), weeklyDiscountedClaims: Number(formValue(form, "weeklyDiscountedClaims")), remainingDiscountedClaims: Number(formValue(form, "remainingDiscountedClaims")), ...(formValue(form, "enkaUid") ? { enkaUid: formValue(form, "enkaUid") } : {}) }; try { await client.send("PATCH", "/api/settings", body); await refresh(); setNotice("Settings saved."); } catch (error) { setNotice(error instanceof Error ? error.message : "Settings could not be saved."); } }; return <div className="data-page"><PageHeader eyebrow="Account settings" title="Forecast configuration" /><form className="settings-form" onSubmit={(event) => { void save(event); }}><label>Adventure Rank<input name="adventureRank" type="number" min="1" max="60" defaultValue={data.settings.adventureRank} /></label><label>World Level<select name="worldLevel" defaultValue={data.settings.worldLevel}>{Array.from({ length: 12 }, (_, level) => <option key={level} value={level}>{level}{level >= 9 ? " · not configured" : ""}</option>)}</select></label><label>Server region<select name="serverRegion" defaultValue={data.settings.serverRegion}>{["Asia", "America", "Europe", "TW_HK_MO"].map((region) => <option key={region}>{region}</option>)}</select></label><label>Server timezone<input name="serverTimeZone" defaultValue={data.settings.serverTimeZone} /></label><label>Display timezone<input name="displayTimeZone" defaultValue={data.settings.displayTimeZone} /></label><label>Resin budget / day<input name="resinPerDay" type="number" min="0" max="360" defaultValue={data.settings.resinPerDay} /></label><label>Resin cap<input name="resinCap" type="number" min="160" max="200" defaultValue={data.settings.resinCap} /></label><label>Weekly discounted claims<input name="weeklyDiscountedClaims" type="number" min="0" max="3" defaultValue={data.settings.weeklyDiscountedClaims} /></label><label>Discounts remaining<input name="remainingDiscountedClaims" type="number" min="0" max="3" defaultValue={data.settings.remainingDiscountedClaims} /></label><label>Enka UID<input name="enkaUid" inputMode="numeric" defaultValue={data.settings.enkaUid ?? ""} /></label><button className="gold">Save settings</button></form><div className="data-status"><h2>Data freshness</h2>{data.dataStatus.providers.length ? data.dataStatus.providers.map((provider) => <p key={provider.provider}><strong>{provider.provider}</strong> · {provider.lastSuccessAt ?? "Not synchronized"}{provider.lastError && ` · ${provider.lastError}`}</p>) : <p>Local fixture data active. Production provider sync has not run.</p>}</div><p className="notice" aria-live="polite">{notice}</p></div>; }

function AddPlanForm({ client, existingCharacterIds, onDone }: { client: Api; existingCharacterIds: readonly string[]; onDone: (message: string) => Promise<void> }) {
  const [rows, setRows] = useState<CatalogResponse["characters"]>([]);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { client.get<ReadonlyArray<CatalogResponse["characters"][number]>>("/api/catalog/characters").then(setRows).catch(() => setMessage("Catalog could not be loaded.")); }, [client]);
  const existing = new Set(existingCharacterIds);
  const visibleRows = rows.filter((row) => {
    if (isGenericTravelerId(row.id)) return false;
    const traveler = parseTravelerProfileId(row.id);
    return traveler === null || row.id === CRYO_TRAVELER_CHARACTER_ID;
  });
  const missing = visibleRows.filter((row) => !existing.has(row.id));
  type CatalogCharacter = CatalogResponse["characters"][number];
  const sortOptions: ReadonlyArray<CollectionSortOption<CatalogCharacter>> = [
    { value: "name-asc", label: "Name · A to Z", compare: (left, right) => compareText(left.name, right.name) },
    { value: "name-desc", label: "Name · Z to A", compare: (left, right) => compareText(right.name, left.name) },
    ...releaseSortOptions,
  ];
  const filterOptions: ReadonlyArray<CollectionFilterOption<CatalogCharacter>> = [
    { value: "release:released", label: "Released", group: "Release state", matches: (row) => row.releaseState === "released" },
    { value: "release:prerelease", label: "Prerelease", group: "Release state", matches: (row) => row.releaseState === "prerelease" },
  ];
  const collection = useCollection(missing, { searchText: (row) => `${row.name} ${releaseLabel(row)}`, sortOptions, filterOptions, defaultSort: "name-asc" });
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    try { await client.send("POST", "/api/character-plans", { characterId: selected }); await onDone("Character plan added."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Plan could not be added."); setBusy(false); }
  };
  const addAll = async (): Promise<void> => {
    if (missing.length === 0 || busy) return;
    if (!window.confirm(`Add ${missing.length} missing characters as Later · Wishlist at level 1? Their targets will also start at level 1. Existing plans will not change.`)) return;
    setBusy(true);
    try {
      const result = await client.send<BulkPlanCreationResponse>("POST", "/api/character-plans/add-all");
      await onDone(`${result.createdCount} missing character${result.createdCount === 1 ? "" : "s"} added as Later · Wishlist.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Missing plans could not be added."); setBusy(false); }
  };
  return <form onSubmit={(event) => { void submit(event); }}>
    <p className="catalog-summary" aria-live="polite">{missing.length} of {visibleRows.length} catalog characters are not in your plans.</p>
    <CollectionRegion label="Character catalog" model={collection} surface="catalog"><div className="catalog-list" role="listbox" aria-label="Character catalog">{collection.items.map((row) => <button type="button" role="option" aria-selected={selected === row.id} key={row.id} onClick={() => setSelected(row.id)}><img src={row.assetUrl ?? ""} alt="" /><span><strong>{row.name}</strong><small>{releaseLabel(row)}{row.releaseState === "prerelease" && " · data may change"}</small></span>{selected === row.id && <Check />}</button>)}</div></CollectionRegion>
    {missing.length === 0 && rows.length > 0 && <p>Every catalog character already has a plan.</p>}
    <p className="form-message">{message}</p>
    <div className="dialog-actions"><button className="primary" disabled={!selected || busy}>Add plan</button><button type="button" className="gold" disabled={missing.length === 0 || busy} onClick={() => { void addAll(); }}>Add all missing ({missing.length})</button></div>
  </form>;
}
type ComparisonField = Readonly<{ name: string; value: number; min: number; max: number }>;
type ComparisonRow = Readonly<{ label: string; current: ComparisonField; target: ComparisonField }>;

function ProgressComparisonTable({ label, rows }: { label: string; rows: ReadonlyArray<ComparisonRow> }) {
  return <table className="comparison-table" aria-label={label}>
    <thead><tr><th scope="col">Progress</th><th scope="col">Current</th><th className="comparison-direction" aria-label="Changes to" /><th scope="col">Target</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.label}>
      <th scope="row">{row.label}</th>
      <td><label><span className="comparison-mobile-label">Current</span><input aria-label={`Current ${row.label.toLowerCase()}`} name={row.current.name} type="number" min={row.current.min} max={row.current.max} defaultValue={row.current.value} /></label></td>
      <td className="comparison-direction" aria-hidden="true"><ArrowRight /></td>
      <td><label><span className="comparison-mobile-label">Target</span><input aria-label={`Target ${row.label.toLowerCase()}`} name={row.target.name} type="number" min={row.target.min} max={row.target.max} defaultValue={row.target.value} /></label></td>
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
  const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const current = { level: Number(formValue(form, "currentLevel")), ascension: Number(formValue(form, "currentAscension")), talents: [Number(formValue(form, "currentNormal")), Number(formValue(form, "currentSkill")), Number(formValue(form, "currentBurst"))] as [number, number, number] };
    const target = { level: Number(formValue(form, "targetLevel")), ascension: Number(formValue(form, "targetAscension")), talents: [Number(formValue(form, "targetNormal")), Number(formValue(form, "targetSkill")), Number(formValue(form, "targetBurst"))] as [number, number, number] };
    const weapon = weaponId ? { ...(plan.weapon ? { instanceId: plan.weapon.instanceId } : {}), weaponId, currentLevel: Number(formValue(form, "weaponCurrentLevel")), currentAscension: Number(formValue(form, "weaponCurrentAscension")), targetLevel: Number(formValue(form, "weaponTargetLevel")), targetAscension: Number(formValue(form, "weaponTargetAscension")), refinement: Number(formValue(form, "refinement")) } : undefined;
    try {
      await client.send("PATCH", `/api/character-plans/${plan.id}`, { ...(travelerAvatarId === null ? {} : { characterId }), priority: formValue(form, "priority"), roleLabel: formValue(form, "roleLabel"), current, target, ...(weapon ? { weapon } : {}) });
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
      <div className="plan-editor-settings">{travelerAvatarId !== null && <label>Traveler element<select aria-label="Traveler element" value={characterId} onChange={(event) => setCharacterId(event.currentTarget.value)}>{isGenericTravelerId(characterId) && <option value={characterId}>Choose an element</option>}{travelerOptions.map((character) => <option key={character.id} value={character.id}>{parseTravelerProfileId(character.id)?.label ?? character.name}</option>)}</select></label>}<label>Priority<select name="priority" defaultValue={plan.priority}>{["Must", "Next", "Later"].map((value) => <option key={value}>{value}</option>)}</select></label><label>Role label<input name="roleLabel" defaultValue={plan.roleLabel ?? ""} /></label></div>
    </section>
    <section className="plan-editor-section"><div className="plan-editor-section-heading"><div><span>Character progression</span><h3>Current <ArrowRight aria-hidden="true" /> Target</h3></div><p>Base talent levels exclude constellation bonuses.</p></div><ProgressComparisonTable label="Character progress comparison" rows={characterRows} /></section>
    <section className="plan-editor-section weapon-editor" aria-label="Weapon progression"><div className="plan-editor-section-heading"><div><span>Equipped weapon</span><h3>Weapon progression</h3></div></div><div className="weapon-editor-settings"><label>Owned / planned weapon<select name="weaponId" value={weaponId} onChange={(event) => setWeaponId(event.currentTarget.value)}><option value="">No weapon</option>{weapons.map((weapon) => <option key={weapon.id} value={weapon.id}>{weapon.name} · {weapon.rarity}-star</option>)}</select></label><label>Refinement<input name="refinement" type="number" min="1" max="5" defaultValue={plan.weapon?.refinement ?? 1} /></label></div><ProgressComparisonTable label="Weapon progress comparison" rows={weaponRows} /></section>
    <p className="form-message" aria-live="polite">{message}</p>
    <div className="dialog-actions plan-editor-actions"><span>Saving recalculates shared inventory, Resin, and queue dates.</span><button className="gold">Save progress and target</button></div>
  </form>;
}
function EnkaForm({ client, defaultUid, onDone }: { client: Api; defaultUid: string; onDone: () => Promise<void> }) { const [uid, setUid] = useState(defaultUid); const [preview, setPreview] = useState<EnkaPreview | null>(null); const [selectedPlans, setSelectedPlans] = useState<string[]>([]); const [selectedCharacters, setSelectedCharacters] = useState<string[]>([]); const [message, setMessage] = useState(""); const load = async (): Promise<void> => { try { const result = await client.send<EnkaPreview>("POST", "/api/import/enka/preview", { uid }); setPreview(result); setSelectedPlans([]); setSelectedCharacters([]); if (!result.showcaseOpen) setMessage("This profile showcase is closed."); } catch (error) { setMessage(error instanceof Error ? error.message : "Enka preview failed."); } }; const toggle = (character: EnkaPreview["characters"][number]): void => { if (character.planId) setSelectedPlans((values) => values.includes(character.planId!) ? values.filter((id) => id !== character.planId) : [...values, character.planId!]); else setSelectedCharacters((values) => values.includes(character.characterId) ? values.filter((id) => id !== character.characterId) : [...values, character.characterId]); }; const apply = async (): Promise<void> => { if (!preview) return; try { await client.send("POST", "/api/import/enka/apply", { previewId: preview.previewId, selectedPlanIds: selectedPlans, selectedCharacterIds: selectedCharacters }); await onDone(); } catch (error) { setMessage(error instanceof Error ? error.message : "Enka import failed."); } }; return <div><label>Public showcase UID<input inputMode="numeric" value={uid} onChange={(event) => setUid(event.target.value)} /></label>{!preview ? <button className="gold" disabled={!/^\d+$/.test(uid)} onClick={() => { void load(); }}>Preview showcase</button> : <fieldset className="enka-preview"><legend>Select updates explicitly</legend>{preview.characters.map((character) => { const selected = character.planId ? selectedPlans.includes(character.planId) : selectedCharacters.includes(character.characterId); return <label key={character.characterId}><input type="checkbox" checked={selected} onChange={() => toggle(character)} /><span><strong>{character.name ?? character.characterId}</strong><small>{character.planId ? "Existing manual plan — current progress only" : "New showcase plan"} · Lv. {character.level} · {character.talents.join("/")}</small></span></label>; })}{preview.reviewBlockedCharacterIds.length > 0 && <p>Talent order needs review for: {preview.reviewBlockedCharacterIds.join(", ")}</p>}<button className="gold" onClick={() => { void apply(); }}>Apply selected</button></fieldset>}<p className="form-message">{message}</p></div>; }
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
