import { MaterialAssetImage, PageHeader } from "./PresentationParts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Archive, ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, ArrowCounterClockwise, Backpack, BookmarkSimple,
  CalendarBlank, CaretDown, CaretRight, Check, CheckCircle, Checks, CircleHalf, Clock,
  Diamond, Drop, ListChecks, MagnifyingGlass, PencilSimple, Play, Plus, ShieldChevron, Sparkle,
  Sword, UsersThree, WarningCircle, type Icon,
} from "@phosphor-icons/react";
import type { Api } from "./App";
import type { ApiDailyTask, ApiInventoryItem, ApiQueueItem, BootstrapResponse, PlanAction, PlanStatus } from "./shared/api";
import { CollectionRegion } from "./CollectionControls";
import { MaterialGuide } from "./MaterialGuide";
import { useCollection, type CollectionSortOption } from "./useCollection";
import {
  catalogCharacters, catalogFilters, catalogSort, formatNumber, humanizeBlocker, materialKindLabel, materialName,
  planFilterOptions, planSearchText, planSortOptions, releaseLabel, releaseSortOptions, sourceLabel, type CatalogCharacter,
} from "./presentation";

function ProgressMetric({ label, current, target, visual = "bar", icon: MetricIcon }: { label: string; current: number; target: number; visual?: "bar" | "ascension" | "talent"; icon?: Icon }) {
  const percent = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
  return <div className={`progress-metric ${visual}`}><span>{label}</span>{visual === "ascension" && <div className="ascension-marks" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <Diamond key={index} weight={index < current ? "fill" : "regular"} />)}</div>}{visual === "talent" && MetricIcon && <MetricIcon className="talent-icon" size={28} weight="duotone" aria-hidden="true" />}<strong>{current} <small>/ {target}</small></strong>{visual === "bar" && <i><b style={{ width: `${percent}%` }} /></i>}</div>;
}
const materialGrades = new Map([
  ["gem", ["Sliver", "Fragment", "Chunk", "Gemstone"]],
  ["talent-book", ["Teachings", "Guide", "Philosophies"]],
]);
type MaterialNeed = {
  id: string; name: string; kind: string; imageUrl: string | null;
  missing: readonly number[]; totalRequired?: number;
};

function MaterialNeeds({ estimate, inventoryItems }: { estimate: ApiQueueItem["estimate"]; inventoryItems: BootstrapResponse["inventoryItems"] }) {
  const { allocationMissing, moraRequired } = estimate;
  const moraMissing = allocationMissing.mora?.[0] ?? 0;
  const groups = new Map<string, MaterialNeed[]>();
  if (moraRequired !== undefined || moraMissing > 0) {
    groups.set(materialKindLabel("currency"), [{
      id: "mora", name: "Mora", kind: "currency",
      imageUrl: inventoryItems.find((item) => item.materialId === "mora")?.imageUrl ?? null,
      missing: [moraMissing], ...(moraRequired === undefined ? {} : { totalRequired: moraRequired }),
    }]);
  }
  for (const item of inventoryItems) {
    const missing = allocationMissing[item.materialId];
    if (item.materialId === "mora" || !missing?.some((amount) => amount > 0)) continue;
    const kind = item.kind;
    let name = materialName(item);
    if (missing.length > 1 && kind === "gem") name = name.replace(/ (Sliver|Fragment|Chunk|Gemstone)$/, "");
    if (missing.length > 1 && kind === "talent-book") name = name.replace(/^(Teachings|Guide|Philosophies) of /, "");
    const entry = { id: item.materialId, name, kind, imageUrl: item.imageUrl, missing };
    const category = materialKindLabel(kind);
    const group = groups.get(category);
    if (group) group.push(entry);
    else groups.set(category, [entry]);
  }
  if (!groups.size) return null;
  return <section className="needed-materials" aria-label="Materials still needed">
    <h3>Materials still needed</h3>
    <div className="material-groups">{[...groups].map(([category, items]) => <section className="material-group" aria-label={category} key={category}>
      <h4>{category}</h4>
      <ul>{items.map(({ id, name, kind, imageUrl, missing, totalRequired }) => <li className="material-need" key={id}>
        <MaterialAssetImage src={imageUrl} materialId={id} />
        <div>
          <span className="material-name">{name}</span>
          {missing.length > 1 ? <dl className="material-grades" aria-label={`${name} needed by grade`}>
            {missing.map((amount, index) => {
              const grade = materialGrades.get(kind)?.[index] ?? `Grade ${index + 1}`;
              return <div key={grade}><dt>{grade}</dt><dd>{formatNumber(amount)}</dd></div>;
            })}
          </dl> : <strong>{formatNumber(missing[0] ?? 0)} needed</strong>}
          {totalRequired !== undefined && <small>
            {formatNumber(totalRequired)} required · {formatNumber(totalRequired - (missing[0] ?? 0))} covered by Inventory
          </small>}
        </div>
      </li>)}</ul>
    </section>)}</div>
  </section>;
}

const states: Record<PlanStatus, { label: string; icon: Icon }> = {
  queued: { label: "Queued", icon: Clock },
  "in-progress": { label: "In Progress", icon: CircleHalf },
  done: { label: "Done", icon: CheckCircle },
  wishlist: { label: "Wishlist", icon: BookmarkSimple },
};
const statuses = Object.keys(states) as PlanStatus[];
const allPlans = (data: BootstrapResponse) => [...data.queue, ...data.inactivePlans];
export type PlanView = PlanStatus | "queue";
export type PlanControls = {
  review: (plan?: ApiQueueItem, bulk?: boolean) => void;
  action: (action: PlanAction, ids: readonly string[], revision?: number) => Promise<void>;
  navigate: (view: PlanView) => void;
  add: () => void;
  edit: (plan: ApiQueueItem) => void;
  import: () => void;
  inventory: () => void;
  mutate: (operation: () => Promise<unknown>, message: string) => Promise<boolean>;
  busy: boolean;
};
type ScreenProps = { data: BootstrapResponse; controls: PlanControls; client: Api };

// Forecast dates are server calendar days, not instants to be converted to another zone.
function calendarDate(day: string, weekday = false) {
  return day ? new Intl.DateTimeFormat("en", { timeZone: "UTC", month: "short", day: "numeric",
    ...(weekday ? { weekday: "short" } : { year: "numeric" }) }).format(new Date(day)) : "Unavailable";
}
function budgetDays(resin: number, perDay: number) {
  return perDay > 0 ? `≈ ${Math.ceil(resin / perDay)} Resin-budget days at ${formatNumber(perDay)}/day`
    : "Set a daily Resin budget to estimate days";
}
function resinForecast(plan: ApiQueueItem) {
  const { blockers, expectedResin } = plan.estimate;
  const hardBlocker = blockers.find((blocker) => /^(missing-canonical-requirements|prerelease-unverified|invalid-progression|rates-not-configured|Progression data is unverified|Selected weapon progress is unavailable)/.test(blocker));
  const missingSource = blockers.find((blocker) => blocker.startsWith("missing-canonical-source:"));
  return {
    blocker: hardBlocker ?? missingSource,
    pendingBoss: blockers.find((blocker) => blocker.startsWith("boss-schedule-pending:")),
    hasEstimate: !hardBlocker && (!missingSource || expectedResin > 0),
  };
}
function Status({ status }: { status: PlanStatus }) {
  const { icon: Symbol, label } = states[status];
  return <span className={`plan-status ${status}`}><Symbol weight="bold" aria-hidden />{label}</span>;
}
function Portrait({ plan }: { plan: ApiQueueItem }) {
  return <img className="plan-portrait" src={plan.imageUrl || "/assets/resin-runway-mark.webp"} alt={`${plan.name} portrait`} />;
}
function ClosePlanButton({ plan, controls }: { plan: ApiQueueItem; controls: PlanControls }) {
  return <button className="subtle-button close-plan" aria-label={`Mark ${plan.name} as done`} onClick={() => controls.review(plan)}>
    <CheckCircle weight="bold" /> Mark as done
  </button>;
}
const sourceNames = {
  mastery: "Talent domain", forgery: "Weapon domain", eliteBoss: "World boss", weeklyBoss: "Weekly boss",
  experienceLey: "Ley Line · Blossom of Revelation", moraLey: "Ley Line · Blossom of Wealth",
};
function activityName(task: ApiDailyTask) {
  const boss = task.kind === "weeklyBoss" || task.kind === "eliteBoss";
  const name = /[A-Z]/.test(task.sourceId) ? task.sourceId : task.sourceId.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return sourceNames[task.kind] + (boss && !/^\d+$/.test(name) ? ` · ${name}` : "");
}
function TaskGroups({ data, client, controls }: ScreenProps) {
  const { today } = data;
  const plans = allPlans(data);
  const ids = new Set(today.tasks.map((task) => task.planId));
  const groups = [...plans.filter((p) => ids.has(p.id)).map((p) => p.id), ...[...ids].filter((id) => !plans.some((p) => p.id === id))];
  return <div className="task-groups">{groups.map((id) => {
    const plan = plans.find((p) => p.id === id);
    const tasks = today.tasks.filter((t) => t.planId === id);
    return <section className="task-group" key={id}>
      <div className="task-identity">
        {plan && <Portrait plan={plan} />} <h3>{plan?.name ?? tasks[0]?.characterName}</h3>
        {plan && <Status status={plan.status} />}
      </div>
      {tasks.map((task) => <label className={`farm-task${task.checked ? " is-checked" : ""}`} key={task.id}>
        <input type="checkbox" aria-label={`Done today · ${plan?.name ?? task.characterName} · ${task.materialName}`} checked={task.checked}
          disabled={controls.busy} onChange={(event) => {
            const checked = event.target.checked;
            void controls.mutate(() => client.send("PUT", "/api/daily-tasks", { day: today.day, id: task.id, checked, revision: data.revision }), "");
          }} />
        <MaterialAssetImage src={task.imageUrl} materialId={task.materialId} />
        <div><strong>{task.materialName}</strong><small>{activityName(task)}</small></div>
        <span>{task.runs} {task.runs === 1 ? "run" : "runs"}<small>{task.resin} Resin{task.discounts ? " · discounted" : ""}</small></span>
      </label>)}
    </section>;
  })}</div>;
}

export function Dashboard(props: ScreenProps) {
  const { data, controls } = props;
  const { today } = data;
  const ready = data.queue.filter((p) => p.ready);
  const blocked = data.queue.filter((p) => p.estimate.blockers.length);
  const checked = today.tasks.filter((t) => t.checked).length;
  const plans = allPlans(data);
  const upcoming = data.queue.map((p) => p.estimate.canStartDate).filter((d) => d > today.day).sort()[0];
  const lastDate = data.queue.map((p) => p.estimate.completionDate).sort().at(-1);
  const forecasts = data.queue.map(resinForecast);
  const incompleteEstimate = forecasts.some((forecast) => forecast.blocker);
  const includesBossEstimates = forecasts.some((forecast) => forecast.hasEstimate && forecast.pendingBoss);
  return <div className="workspace-view today-page">
    <PageHeader eyebrow="Dashboard" title="Today’s farming">
      <button className="gold" disabled={!data.queue.length} onClick={() => controls.review()}><CheckCircle /> Mark plan as done</button>
    </PageHeader>
    {data.settings.worldLevel >= 9 && <div className="warning-banner"><WarningCircle /> World Level {data.settings.worldLevel} rates not configured. WL9–11 remain inactive until a complete versioned set is activated.</div>}
    <div className="today-layout">
      <div className="today-work">
        <section className="paper today-checklist" aria-label="Today's tasks">
          <div className="daily-summary">
            <div><span><ListChecks /> Tasks checked</span><strong>{checked} <small>/ {today.tasks.length}</small></strong>
              <progress value={checked} max={today.tasks.length || 1} aria-label="Tasks checked" /></div>
            <div><span><Drop /> Resin left today</span><strong>{Math.max(0, today.budget - today.spent)} <small>/ {today.budget}</small></strong>
              <progress value={Math.max(0, today.budget - today.spent)} max={today.budget || 1} aria-label="Resin left today" /></div>
          </div>
          <div className="day-line"><span><CalendarBlank /> Game day · {calendarDate(today.day, true)}</span><span>Resets at 04:00 · {data.settings.serverTimeZone}</span></div>
          {today.tasks.length > 0 ? <>
            <TaskGroups {...props} />
            <div className="panel-note">{checked === today.tasks.length && <strong>All tasks checked today. </strong>}
              Check off runs here. Record drops in <button className="text-button" onClick={controls.inventory}>Inventory</button> to update your forecast.
            </div>
          </> : <div className="quiet-day">
            <ListChecks size={37} weight="duotone" />
            <div><h2>{data.queue.length ? "No Resin runs today" : "Your farming queue is empty"}</h2>
              <p>{upcoming ? `Next available run · ${calendarDate(upcoming, true)}` : blocked.length ? "Review the outstanding items below."
                : ready.length ? "Review the ready plans below or set another goal in Planner." : "Set a character or weapon goal in Planner to see daily tasks."}</p>
              {!ready.length && !blocked.length && <button className="text-button" onClick={() => controls.navigate("queue")}>Open Planner <ArrowRight /></button>}
            </div>
          </div>}
        </section>
        {ready.length > 0 && <section className="paper review-list">
          <h2><CheckCircle weight="duotone" /> Ready to mark done <small>{ready.length}</small></h2>
          {ready.slice(0, 4).map((plan) => <div className="review-row" key={plan.id}>
            <Portrait plan={plan} /><div><h3>{plan.name}</h3><Status status={plan.status} /></div>
            <ClosePlanButton plan={plan} controls={controls} />
          </div>)}
          {ready.length > 4 && <button className="text-button" onClick={() => controls.navigate("queue")}>View all in Planner <ArrowRight /></button>}
        </section>}
        {blocked.length > 0 && <section className="paper review-list blockers-list">
          <h2><WarningCircle weight="duotone" /> Blocked plans <small>{blocked.length}</small></h2>
          {blocked.slice(0, 3).map((p) => <div className="review-row" key={p.id}><Portrait plan={p} /><div><h3>{p.name}</h3>
            <p>{humanizeBlocker(p.estimate.blockers[0]!, data.inventoryItems)}{p.estimate.blockers.length > 1 && ` · +${p.estimate.blockers.length - 1} more`}</p></div></div>)}
          <button className="text-button" onClick={() => controls.navigate("queue")}>Review in Planner <ArrowRight /></button>
        </section>}
      </div>
      <aside className="today-rail">
        <section className="paper overview"><h2>Plan overview</h2>
          {statuses.map((status) => <button key={status} onClick={() => controls.navigate(status)}>
            <Status status={status} /><strong>{plans.filter((p) => p.status === status).length}</strong><CaretRight />
          </button>)}
          <button className="text-button" onClick={() => controls.navigate("queue")}>Manage plans <ArrowRight /></button>
        </section>
        <section className="paper runway-estimate"><h2>Estimated Resin Needed</h2>
          <strong><Drop weight="duotone" /> {incompleteEstimate && !data.estimates.expectedResin ? "Unknown" : formatNumber(data.estimates.expectedResin)}</strong>
          {(!incompleteEstimate || data.estimates.expectedResin > 0) && <span>{budgetDays(data.estimates.expectedResin, data.settings.resinPerDay)}</span>}
          {includesBossEstimates && <p>Includes estimates based on boss material types.</p>}
          {incompleteEstimate && <p>Some material costs are unavailable.</p>}
          {data.queue.length > 0 && <p>{blocked.length ? "Forecast blocked by outstanding items" : ready.length === data.queue.length ? "All queued plans are ready for review" : `Forecast through ${calendarDate(lastDate ?? "")}`}</p>}
        </section>
      </aside>
    </div>
  </div>;
}

function PlanDetails({ plan, data, forecast, primaryBlocker }: {
  plan: ApiQueueItem; data: BootstrapResponse; forecast: ReturnType<typeof resinForecast>; primaryBlocker: string | undefined;
}) {
  return <div className="plan-details">
    <div className="hero-progress">
      <ProgressMetric label="Level" current={plan.current.level} target={plan.target.level} />
      <ProgressMetric label="Ascension" current={plan.current.ascension} target={plan.target.ascension} visual="ascension" />
      <ProgressMetric label="Normal Attack" current={plan.current.talents[0]} target={plan.target.talents[0]} visual="talent" icon={Sword} />
      <ProgressMetric label="Skill" current={plan.current.talents[1]} target={plan.target.talents[1]} visual="talent" icon={Sparkle} />
      <ProgressMetric label="Burst" current={plan.current.talents[2]} target={plan.target.talents[2]} visual="talent" icon={ShieldChevron} />
      <div className="weapon-metric">
        {plan.weapon?.imageUrl && <img src={plan.weapon.imageUrl} alt="" />}
        <span>Weapon</span><strong>{plan.weapon?.name ?? "Not selected"}</strong>
        {plan.weapon && <small>Lv. {plan.weapon.currentLevel} → {plan.weapon.targetLevel} · R{plan.weapon.refinement}</small>}
      </div>
    </div>
    <MaterialNeeds estimate={plan.estimate} inventoryItems={data.inventoryItems} />
    {plan.status !== "wishlist" && plan.status !== "done" && forecast.hasEstimate && <div className="detail-stats">
      <strong>{forecast.blocker ? "Partial Resin estimate" : "Estimated Resin Needed"} · {formatNumber(plan.estimate.expectedResin)}</strong>
      <span>{budgetDays(plan.estimate.expectedResin, data.settings.resinPerDay)}</span>
      <span>Observed-yield bounds · {formatNumber(plan.estimate.bestResin)}–{formatNumber(plan.estimate.conservativeResin)}</span>
    </div>}
    {plan.estimate.blockers.filter((blocker) => blocker !== primaryBlocker).map((blocker) => <p key={blocker} className="blocker-note">{humanizeBlocker(blocker, data.inventoryItems)}</p>)}
  </div>;
}

function PlanRow({ data, controls, plan, client, move, index }: ScreenProps & {
  plan: ApiQueueItem; move: ((index: number, direction: number) => void) | null; index: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const { estimate, status } = plan;
  const forecast = resinForecast(plan);
  const primaryBlocker = forecast.blocker ?? forecast.pendingBoss ?? estimate.blockers[0];
  const archived = () => {
    if (window.confirm(`Remove ${plan.name} and its saved plan? Use Mark as done to keep the plan.`)) {
      void controls.mutate(() => client.send("DELETE", `/api/character-plans/${plan.id}`), "Plan removed.");
    }
  };
  const active = index >= 0;
  return <article className="paper plan-row" aria-label={`${plan.name} plan`}>
    <div className="plan-lead">
      {active && <div className="queue-position">
        <b className="rank">{index + 1}</b>
        {move && <div className="arrange">
          <button aria-label={`Move ${plan.name} up`} disabled={index === 0 || controls.busy} onClick={() => move(index, -1)}><ArrowUp /></button>
          <button aria-label={`Move ${plan.name} down`} disabled={index + 1 === data.queue.length || controls.busy} onClick={() => move(index, 1)}><ArrowDown /></button>
        </div>}
      </div>}
      <Portrait plan={plan} />
      <div className="plan-title"><h2>{plan.name}</h2>
        <div className="status-line"><Status status={status} />
          {plan.ready && <span className="plan-status ready"><Checks /> Ready to mark done</span>}
          {estimate.blockers.length > 0 && <span className="plan-status blocked"><WarningCircle /> Blocked</span>}
          {plan.changeMarker && <span className="change-badge">Requirements changed</span>}
        </div>
        <div className="row-meta">{active && <span>{plan.priority}{plan.roleLabel && plan.roleLabel !== "Wishlist" ? ` · ${plan.roleLabel}` : ""}</span>}
          <span>{sourceLabel(plan)}</span>{plan.releaseState === "prerelease" && <span>Data may change</span>}</div>
      </div>
      <div className="plan-forecast">
        {active && <><strong>{forecast.hasEstimate ? `${formatNumber(estimate.expectedResin)} Resin` : "Resin unknown"}</strong>
          {forecast.hasEstimate && (forecast.blocker
            ? <span>Partial estimate</span>
            : forecast.pendingBoss && <span>Includes boss-type estimates</span>)}
          {!plan.ready && !estimate.blockers.length && <span>Forecast · {calendarDate(estimate.completionDate)}</span>}
          {!plan.ready && forecast.hasEstimate && estimate.expectedResin > 0 && estimate.canStartDate && <small>Next run · {calendarDate(estimate.canStartDate, true)}</small>}
        </>}
        {plan.completedAt && <span>Completed · {new Intl.DateTimeFormat("en", { timeZone: data.settings.displayTimeZone, dateStyle: "medium" }).format(new Date(plan.completedAt))}</span>}
      </div>
    </div>
    {primaryBlocker && <p className="blocker-note">{humanizeBlocker(primaryBlocker, data.inventoryItems)}
      {!expanded && estimate.blockers.length > 1 && ` · +${estimate.blockers.length - 1} more`}</p>}
    <div className="plan-actions">
      <button className="text-button" aria-expanded={expanded} aria-label={`Details for ${plan.name}`} onClick={() => setExpanded(!expanded)}>
        {expanded ? <CaretDown /> : <CaretRight />} Details</button>
      <span className="plan-level">Lv. {plan.current.level}{active && ` → ${plan.target.level}`}{plan.weapon && ` · ${plan.weapon.name}`}</span>
      <div className="row-buttons">
        {status === "done" ? <>
          <button className="text-button" title="Restore previous progress" disabled={controls.busy} onClick={() => void controls.action("undo", [plan.id])}>Undo completion</button>
          <button className="subtle-button" title="Keep achieved progress and set a new goal" disabled={controls.busy} onClick={() => void controls.action("reopen", [plan.id])}><ArrowCounterClockwise /> Reopen</button>
        </> : <>
          <button className="subtle-button" onClick={() => controls.edit(plan)}><PencilSimple />{status === "wishlist" ? "Set goal" : "Edit plan"}</button>
          {status === "queued" && !plan.ready && <button className="subtle-button" disabled={controls.busy} onClick={() => void controls.action("start", [plan.id])}><Play /> Start</button>}
          {active && <ClosePlanButton controls={controls} plan={plan} />}
          <button className="text-button remove-plan" aria-label={`Archive ${plan.name}`} title="Remove plan" onClick={archived}><Archive /></button>
        </>}
      </div>
    </div>
    {expanded && <PlanDetails plan={plan} data={data} forecast={forecast} primaryBlocker={primaryBlocker} />}
  </article>;
}

export function Planner(props: ScreenProps & { view: PlanView }) {
  const { data, controls, view } = props;
  const all = allPlans(data);
  const readyCount = data.queue.filter((p) => p.ready).length;
  return <div className="workspace-view planner-page">
    <PageHeader eyebrow="Planner" title="Character plans">
      <div className="heading-actions">
        <button className="subtle-button" onClick={controls.import}><UsersThree /> Import Enka UID</button>
        <button className="gold" onClick={controls.add}><Plus /> Add character</button>
      </div>
    </PageHeader>
    <div className="plan-bar">
      <div className="status-tabs" role="group" aria-label="Plan views">
        {(["queue", ...statuses] as const).map((key) => <button key={key} aria-pressed={view === key} onClick={() => controls.navigate(key)}>
          {key === "queue" ? "Active queue" : states[key].label}
          <span>{key === "queue" ? data.queue.length : all.filter((p) => p.status === key).length}</span>
        </button>)}
      </div>
      <button className="subtle-button close-plan" disabled={!readyCount} onClick={() => controls.review(undefined, true)}>
        <Checks /> Mark ready plans as done ({readyCount})
      </button>
    </div>
    <PlanCollection key={view} {...props} />
  </div>;
}

function PlanCollection(props: ScreenProps & { view: PlanView }) {
  const { data, controls, client, view } = props;
  const plans = view === "queue" ? data.queue : allPlans(data).filter((p) => p.status === view);
  const inactive = view === "done" || view === "wishlist";
  const sorts: readonly CollectionSortOption<ApiQueueItem>[] = !inactive ? planSortOptions : [
    ...(view === "done" ? [{ value: "closed", label: "Recently completed", compare: (a: ApiQueueItem, b: ApiQueueItem) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "") }] : []),
    ...planSortOptions.filter((s) => /^(name|version|level)-/.test(s.value)),
  ];
  const collection = useCollection(plans, {
    searchText: planSearchText, sortOptions: sorts, defaultSort: sorts[0]!.value,
    filterOptions: planFilterOptions(plans).filter((f) => !inactive || f.group === "Release state"),
  });
  const reorder = view === "queue" && collection.sortValue === "queue" && !collection.query.trim() && !collection.activeFilterValues.length;
  const move = (index: number, delta: number) => {
    const ids = data.queue.map((p) => p.id);
    ids.splice(index + delta, 0, ...ids.splice(index, 1));
    void controls.mutate(() => client.send("PUT", "/api/queue", { mode: "manual", ids }), "Manual queue order saved.").then((ok) => {
      if (ok) collection.setPage(Math.floor((index + delta) / collection.pageSize) + 1);
    });
  };
  return <>
    <div className="queue-info">
      {inactive ? (view === "done" ? "Reopen to keep achieved progress. Use Undo completion to restore the previous values." : "Set a goal to move a character into the farming queue.")
        : <><span><strong>{data.queueMode === "manual" ? "Manual queue" : "Recommended queue"}</strong> · {reorder ? "Use the arrows to change farming priority. Earlier plans get materials first." : "Order by changes this view only. Return to the unfiltered Active queue to move plans."}</span>
          {view === "queue" && data.queueMode === "manual" && <button className="text-button"
            onClick={() => void controls.mutate(() => client.send("POST", "/api/queue/reset-recommendation"), "Automatic recommendation restored.")}><ArrowCounterClockwise /> Reset recommendation</button>}</>}
    </div>
    <CollectionRegion label={view === "done" ? "Completed plans" : view === "wishlist" ? "Wishlist" : "Build queue"} model={collection} surface="planner" emptyContent={plans.length ? undefined :
      <div className="paper quiet-day"><ListChecks size={34} /><div><h2>{view === "queue" ? "No active plans" : `No plans in ${states[view].label}`}</h2>
        {view === "queue" && (data.inactivePlans.some((p) => p.status === "wishlist")
          ? <button className="text-button" onClick={() => controls.navigate("wishlist")}>Set a goal in Wishlist <ArrowRight /></button>
          : <button className="text-button" onClick={controls.add}>Choose a character <ArrowRight /></button>)}
        {view === "wishlist" && <p>Characters you save for later will appear here.</p>}</div></div>}>
      <div className="plan-rows" aria-label="Build queue">
        {collection.items.map((plan) => <PlanRow key={plan.id} {...props} plan={plan} move={reorder ? move : null} index={data.queue.findIndex((p) => p.id === plan.id)} />)}
      </div>
    </CollectionRegion>
  </>;
}

export function CompletionReview({ plans, bulk, controls, revision, inventory }: {
  plans: readonly ApiQueueItem[]; bulk: boolean; controls: PlanControls; revision: number; inventory: readonly ApiInventoryItem[];
}) {
  const [selected, setSelected] = useState(() => bulk || plans.length === 1 ? plans.map((p) => p.id) : []);
  const [query, setQuery] = useState("");
  const visible = plans.filter((p) => p.name.toLowerCase().includes(query.toLowerCase().trim()));
  return <div className="completion-review">
    <p>{bulk ? "Ready plans from every page have 0 Resin left and no outstanding materials. Uncheck any you haven’t finished in game."
      : "Confirm you’ve reached the targets below in game, even if your saved progress is out of date."}</p>
    {!bulk && plans.length > 1 && <label className="review-search"><MagnifyingGlass /><input type="search"
      aria-label="Find a plan to close" placeholder="Find a character" value={query} onChange={(e) => { setQuery(e.target.value); setSelected([]); }} /></label>}
    <div className="review-options">
      {!visible.length && <p>No matching plans</p>}
      {visible.map((p) => {
        const checked = selected.includes(p.id);
        return <label className={checked ? "is-selected" : ""} key={p.id}>
          {(bulk || plans.length > 1) && <input type={bulk ? "checkbox" : "radio"} name="selection" aria-label={p.name}
            checked={checked} onChange={() => setSelected(!bulk ? [p.id] : checked ? selected.filter((id) => id !== p.id) : [...selected, p.id])} />}
          <Portrait plan={p} /><div><strong>{p.name}</strong>
            {(checked || bulk) && <>
              <span>Level {p.current.level} → {p.target.level} · Ascension {p.current.ascension} → {p.target.ascension}</span>
              <span>Talents {p.current.talents.join("/")} → {p.target.talents.join("/")}</span>
              {p.weapon && <span>{p.weapon.name} · Level {p.weapon.currentLevel} → {p.weapon.targetLevel} · Ascension {p.weapon.currentAscension} → {p.weapon.targetAscension}</span>}
              {!p.ready && <div className="review-warning">
                {p.estimate.expectedResin > 0 && <span>Still estimated · {formatNumber(p.estimate.expectedResin)} Resin</span>}
                {p.estimate.blockers.map((b) => <span key={b}>{humanizeBlocker(b, inventory)}</span>)}
              </div>}
            </>}
          </div>
        </label>;
      })}
    </div>
    <p className="review-note"><Backpack /> Current will match Target. Inventory stays unchanged. Update any materials you used so the next plan gets an accurate estimate.</p>
    <div className="dialog-actions"><button className="gold" disabled={controls.busy || !selected.length}
      onClick={() => void controls.action(bulk ? "complete-ready" : "complete", selected, revision)}>
      <Check />{bulk ? `Mark ${selected.length} as done` : "Confirm done"}
    </button></div>
  </div>;
}

export function CharactersPage({ client, planStatuses, adding, onAdd }: {
  client: Api;
  planStatuses: ReadonlyMap<string, PlanStatus>;
  adding: boolean;
  onAdd: (character: CatalogCharacter) => Promise<void>;
}) {
  const [rows, setRows] = useState<CatalogCharacter[] | null>(null);
  const [message, setMessage] = useState("");
  const [character, setCharacter] = useState<CatalogCharacter | null>(null);
  const origin = useRef<{ trigger: HTMLButtonElement; scroller: HTMLElement | null; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!origin.current) return;
    const { trigger, scroller, top } = origin.current;
    if (scroller) scroller.scrollTop = character ? 0 : top;
    if (!character) {
      trigger.focus({ preventScroll: true }); origin.current = null;
    }
  }, [character]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const list = await client.get<CatalogCharacter[]>("/api/catalog/characters");
      if (alive) setRows(catalogCharacters(list));
    };
    const refresh = async () => {
      try {
        await load(); // Render the saved catalog before waiting for any provider.
        if (!alive) return;
        const result = await client.send<{ changed: boolean; offline?: boolean }>("POST", "/api/catalog/characters/discover");
        if (!alive) return;
        if (result.changed) await load();
        setMessage(result.offline ? "Showing the saved catalog. Automatic discovery will retry later." : "");
      } catch { if (alive) setMessage("Could not refresh the character catalog."); }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 900_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [client]);
  const sortOptions: CollectionSortOption<CatalogCharacter>[] = [
    { value: "featured", label: "Prerelease first", compare: (a, b) =>
      Number(b.releaseState === "prerelease") - Number(a.releaseState === "prerelease") || releaseSortOptions[0]!.compare(a, b) },
    ...catalogSort,
  ];
  const collection = useCollection(rows ?? [], { searchText: (row) => `${row.name} ${releaseLabel(row)}`, sortOptions, filterOptions: catalogFilters, defaultSort: "featured" });
  const planAction = (row: CatalogCharacter, style: "subtle-button" | "gold") => {
    const status = planStatuses.get(row.id);
    if (status) return <Status status={status} />;
    return <button type="button" className={`${style} character-plan-button`} disabled={adding}
      aria-label={`Add to plan: ${row.name}`} onClick={() => void onAdd(row)}>
      <Plus weight="bold" aria-hidden="true" />Add to plan
    </button>;
  };
  return <><div className="workspace-view catalog-page" hidden={character !== null}>
    <PageHeader eyebrow="Characters" title="Character catalog">
      {rows && <span className="catalog-count"><UsersThree />{rows.length} characters · {rows.filter((r) => r.releaseState === "prerelease").length} prerelease</span>}
    </PageHeader>
    {message && <p role="status">{message}</p>}
    {!rows ? !message && <p>Loading characters…</p> : <CollectionRegion label="Characters" model={collection} surface="roster">
      <div className="portrait-grid">{collection.items.map((row) => <article className={`paper catalog-portrait ${row.releaseState}`} key={row.id}>
        <div><img src={row.assetUrl || "/assets/resin-runway-mark.webp"} alt="" /></div>
        <h2>{row.name}</h2><span className={`source-badge ${row.releaseState}`}>{releaseLabel(row)}</span>
        {row.releaseState === "prerelease" && <small>Data may change</small>}
        <button className="catalog-guide-trigger" type="button" aria-label={`View ${row.name} material guide`} onClick={(event) => {
          const trigger = event.currentTarget, scroller = trigger.closest<HTMLElement>(".content");
          origin.current = { trigger, scroller, top: scroller?.scrollTop ?? 0 };
          setCharacter(row);
        }}><span aria-hidden="true"><ArrowUpRight weight="bold" /></span></button>
        <footer className="catalog-plan-action">{planAction(row, "subtle-button")}</footer>
      </article>)}</div>
    </CollectionRegion>}
  </div>{character && <MaterialGuide key={character.id} character={character} client={client} onBack={() => setCharacter(null)}
    planAction={planAction(character, "gold")} />}</>;
}
