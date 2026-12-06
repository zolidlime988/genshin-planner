import { activityName, calendarDate, planStatusLabels } from "./shared/activity";
import { CharacterSplash, CraftingBreakdown, MaterialAssetImage, PageHeader } from "./PresentationParts";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Archive, ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, ArrowCounterClockwise, Backpack, BookmarkSimple,
  CalendarBlank, CaretRight, Check, CheckCircle, Checks, CircleHalf, Clock,
  Diamond, Drop, DropSlash, Info, ListChecks, MagnifyingGlass, PencilSimple, Play, Plus, ShieldChevron, Sparkle,
  Sword, UsersThree, WarningCircle, type Icon,
} from "@phosphor-icons/react";
import type { Api } from "./App";
import type { ApiInventoryItem, ApiQueueItem, BootstrapResponse, PlanAction, PlanStatus } from "./shared/api";
import { toLocalAssetUrl } from "./shared/assets";
import { resinLeftToday } from "./shared/scheduler";
import { CollectionRegion } from "./CollectionControls";
import { MaterialGuide } from "./MaterialGuide";
import { guidePath, isPlainClick, pagePaths, statuses, type PlanView } from "./navigation";
import { Collapsible } from "./ui/Collapsible";
import { CharacterGridSkeleton, PlanRowsSkeleton, Spinner } from "./ui/Loading";
import { Tooltip } from "./ui/Tooltip";
import { useCollection, type CollectionSnapshot, type CollectionSortOption } from "./useCollection";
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
type MaterialProgressState = "done" | "in-progress" | "not-started";

type MaterialNeed = {
  id: string; name: string; kind: string; imageUrl: string | null;
  required: readonly number[]; covered: readonly number[]; missing: readonly number[]; crafted: readonly number[];
  status: MaterialProgressState; outsideResin: boolean;
};

const materialStatusMeta: Record<MaterialProgressState, { label: string; icon: Icon }> = {
  done: { label: planStatusLabels["done"], icon: CheckCircle },
  "in-progress": { label: planStatusLabels["in-progress"], icon: CircleHalf },
  "not-started": { label: "Not Started", icon: Clock },
};

function MaterialStatusChip({ status }: { status: MaterialProgressState }) {
  const { label, icon: Emblem } = materialStatusMeta[status];
  return (
    <span className={`material-status-chip ${status}`}>
      <Emblem weight="bold" aria-hidden="true" />
      {label}
    </span>
  );
}

const outsideResinPattern = /^Obtain [\d.]+ (\S+) outside resin farming$/;
const materialList = new Intl.ListFormat("en");
function outsideResinMaterialId(blocker: string): string | null {
  return blocker.match(outsideResinPattern)?.[1] ?? null;
}

function progressStateFor(required: readonly number[], missing: readonly number[]): MaterialProgressState {
  const totalMissing = missing.reduce((acc, value) => acc + value, 0);
  if (totalMissing <= 0) return "done";
  const totalRequired = required.reduce((acc, value) => acc + value, 0);
  const totalCovered = Math.max(0, totalRequired - totalMissing);
  return totalCovered > 0 ? "in-progress" : "not-started";
}

function buildMaterialNeedGroups(
  estimate: ApiQueueItem["estimate"],
  inventoryItems: BootstrapResponse["inventoryItems"],
): { groups: Array<[string, MaterialNeed[]]>; shownIds: Set<string> } {
  const { allocationMissing, allocationRequired, allocationCrafted, moraRequired, blockers } = estimate;
  const outsideResinIds = new Set(blockers.map(outsideResinMaterialId).filter((id): id is string => id !== null));
  const moraMissing = allocationMissing.mora?.[0] ?? 0;
  const moraReq = allocationRequired?.mora?.[0] ?? moraRequired;
  const groups = new Map<string, MaterialNeed[]>();
  const shownIds = new Set<string>();

  if ((moraReq !== undefined && moraReq > 0) || moraMissing > 0) {
    const req = moraReq ?? moraMissing;
    const cov = Math.max(0, req - moraMissing);
    shownIds.add("mora");
    groups.set(materialKindLabel("currency"), [{
      id: "mora", name: "Mora", kind: "currency",
      imageUrl: inventoryItems.find((item) => item.materialId === "mora")?.imageUrl ?? null,
      required: [req], covered: [cov], missing: [moraMissing], crafted: [0],
      status: progressStateFor([req], [moraMissing]),
      outsideResin: outsideResinIds.has("mora"),
    }]);
  }

  for (const item of inventoryItems) {
    if (item.materialId === "mora") continue;
    const reqRaw = allocationRequired?.[item.materialId];
    const missRaw = allocationMissing[item.materialId];
    const craftRaw = allocationCrafted?.[item.materialId];
    const hasReq = reqRaw?.some((amount) => amount > 0) ?? false;
    const hasMiss = missRaw?.some((amount) => amount > 0) ?? false;
    if (!hasReq && !hasMiss) continue;

    const length = Math.max(reqRaw?.length ?? 0, missRaw?.length ?? 0);
    const required = Array.from({ length }, (_, index) => Math.max(reqRaw?.[index] ?? 0, missRaw?.[index] ?? 0));
    const missing = Array.from({ length }, (_, index) => missRaw?.[index] ?? 0);
    const covered = required.map((req, index) => Math.max(0, req - (missing[index] ?? 0)));
    const crafted = Array.from({ length }, (_, index) => craftRaw?.[index] ?? 0);

    shownIds.add(item.materialId);
    const kind = item.kind;
    let name = materialName(item);
    if (length > 1 && kind === "gem") name = name.replace(/ (Sliver|Fragment|Chunk|Gemstone)$/, "");
    if (length > 1 && kind === "talent-book") name = name.replace(/^(Teachings|Guide|Philosophies) of /, "");
    const entry: MaterialNeed = {
      id: item.materialId,
      name,
      kind,
      imageUrl: item.imageUrl,
      required,
      covered,
      missing,
      crafted,
      status: progressStateFor(required, missing),
      outsideResin: outsideResinIds.has(item.materialId),
    };
    const category = materialKindLabel(kind);
    const group = groups.get(category);
    if (group) group.push(entry);
    else groups.set(category, [entry]);
  }

  // Keep incomplete categories first and completed ("Done") categories neatly grouped after.
  const ordered = [...groups].sort(([, leftItems], [, rightItems]) => {
    const leftDone = leftItems.every((item) => item.status === "done") ? 1 : 0;
    const rightDone = rightItems.every((item) => item.status === "done") ? 1 : 0;
    return leftDone - rightDone;
  });

  return { groups: ordered, shownIds };
}

function MaterialNeeds({ groups }: { groups: Array<[string, MaterialNeed[]]> }) {
  if (!groups.length) return null;
  const allItems = groups.flatMap(([, items]) => items);
  const doneCount = allItems.filter((item) => item.status === "done").length;

  return <section className="needed-materials" aria-label="Required materials">
    <div className="needed-materials-head">
      <h3>Required materials</h3>
      <span className={`materials-summary-chip${doneCount === allItems.length ? " is-done" : ""}`}>
        {doneCount} / {allItems.length} done
      </span>
    </div>
    <div className="material-groups">{groups.map(([category, items]) => {
      const outsideResinNames = items.filter((item) => item.outsideResin && item.status !== "done").map((item) => item.name);
      const groupAllDone = items.length > 0 && items.every((item) => item.status === "done");
      const singleItem = items.length === 1 ? items[0] : null;
      return <section className={`material-group${groupAllDone ? " is-done" : ""}`} aria-label={category} key={category}>
        <header className="material-group-head">
          <div className="material-group-title">
            <h4>{category}</h4>
            {outsideResinNames.length > 0 && (
              <Tooltip
                label={`Outside Resin for ${category}`}
                heading="Outside Resin"
                content={`Collect ${materialList.format(outsideResinNames)} without spending Resin.`}
                triggerClassName="outside-resin-info"
              >
                <Info size={17} weight="bold" aria-hidden="true" />
              </Tooltip>
            )}
          </div>
          {singleItem && <MaterialStatusChip status={singleItem.status} />}
        </header>
        <ul>{items.map(({ id, name, kind, imageUrl, required, covered, missing, crafted, status }) => {
          const singleTier = required.length <= 1;
          const reqVal = required[0] ?? 0;
          const covVal = covered[0] ?? 0;
          const missVal = missing[0] ?? 0;
          const percent = reqVal > 0 ? Math.min(100, Math.round((covVal / reqVal) * 100)) : 100;
          return <li className={`material-need${status === "done" ? " is-done" : ""}`} key={id}>
            <MaterialAssetImage src={imageUrl} materialId={id} />
            <div className="material-need-body">
              <div className="material-need-head">
                <span className="material-name">{name}</span>
                {!singleItem && <MaterialStatusChip status={status} />}
              </div>
              {!singleTier ? (
                <dl className="material-grades" aria-label={`${name} progress by grade`}>
                  {required.map((req, index) => {
                    const cov = covered[index] ?? 0;
                    const miss = missing[index] ?? 0;
                    const craft = crafted[index] ?? 0;
                    if (req === 0 && miss === 0 && required.some((val) => val > 0)) return null;
                    const grade = materialGrades.get(kind)?.[index] ?? `Grade ${index + 1}`;
                    const gradeState = miss === 0 ? "is-done" : cov > 0 ? "is-partial" : "is-empty";
                    return <div key={grade} className={gradeState}>
                      <dt>{grade}</dt>
                      <dd>
                        {formatNumber(cov)}<span>/{formatNumber(req)}</span>
                        {craft > 0 && (
                          <Tooltip
                            label={`Includes ${formatNumber(craft)} crafted 3:1`}
                            heading="3:1 Alchemy crafting"
                            content={<CraftingBreakdown rows={[{ grade, crafted: craft, needed: miss }]} />}
                            triggerClassName="material-craft-trigger"
                          >
                            <Sparkle className="material-craft-mark" weight="fill" aria-hidden="true" />
                          </Tooltip>
                        )}
                      </dd>
                    </div>;
                  })}
                </dl>
              ) : (
                <div className="material-single-progress">
                  <div className="material-progress-line">
                    <strong>{formatNumber(covVal)} <small>/ {formatNumber(reqVal)}</small></strong>
                    {missVal > 0 && covVal > 0 && <span className="material-left">{formatNumber(missVal)} left</span>}
                  </div>
                  <div className="material-progress-bar" aria-hidden="true">
                    <i className={status} style={{ width: `${percent}%` }} />
                  </div>
                </div>
              )}
            </div>
          </li>;
        })}</ul>
      </section>;
    })}</div>
  </section>;
}

const states: Record<PlanStatus, { label: string; icon: Icon }> = {
  queued: { label: planStatusLabels["queued"], icon: Clock },
  "in-progress": { label: planStatusLabels["in-progress"], icon: CircleHalf },
  done: { label: planStatusLabels["done"], icon: CheckCircle },
  wishlist: { label: planStatusLabels["wishlist"], icon: BookmarkSimple },
};
const planViewOrder: readonly PlanView[] = ["queue", ...statuses];
const allPlans = (data: BootstrapResponse) => [...data.queue, ...data.inactivePlans];
export type PlanControls = {
  review: (plan?: ApiQueueItem, bulk?: boolean) => void;
  action: (action: PlanAction, ids: readonly string[], revision?: number) => Promise<void>;
  navigate: (view: PlanView) => void;
  add: () => void;
  edit: (plan: ApiQueueItem) => void;
  import: () => void;
  inventory: () => void;
  mutate: (operation: () => Promise<unknown>, message: string, pendingKey?: string) => Promise<boolean>;
  busy: boolean;
  pendingKey?: string | null;
};
type ScreenProps = { data: BootstrapResponse; controls: PlanControls; client: Api };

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
  const fallback = "/assets/resin-runway-mark.webp";
  const src = toLocalAssetUrl(plan.imageUrl) || fallback;
  return <img className="plan-portrait" src={src} alt={`${plan.name} portrait`} onError={(event) => {
    if (event.currentTarget.getAttribute("src") !== fallback) event.currentTarget.src = fallback;
  }} />;
}
function ClosePlanButton({ plan, controls }: { plan: ApiQueueItem; controls: PlanControls }) {
  return <button className="subtle-button close-plan" aria-label={`Mark ${plan.name} as done`} onClick={() => controls.review(plan)}>
    <CheckCircle weight="bold" /> Mark as done
  </button>;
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
      {tasks.map((task) => {
        const isPending = controls.pendingKey === `task:${task.id}`;
        return <label className={`farm-task${task.checked ? " is-checked" : ""}${isPending ? " is-pending" : ""}`} key={task.id} aria-busy={isPending || undefined}>
          <input type="checkbox" aria-label={`Done today · ${plan?.name ?? task.characterName} · ${task.materialName}`} checked={task.checked}
            disabled={controls.busy} onChange={(event) => {
              const checked = event.target.checked;
              void controls.mutate(() => client.send("PUT", "/api/daily-tasks", { day: today.day, id: task.id, checked, revision: data.revision }), "", `task:${task.id}`);
            }} />
          <MaterialAssetImage src={task.imageUrl} materialId={task.materialId} />
          <div>
            <strong>{task.materialName}{isPending && <Spinner size={13} className="inline-action-spinner" />}</strong>
            <small>{activityName(task)}</small>
          </div>
          <span>{task.runs} {task.runs === 1 ? "run" : "runs"}<small>{task.resin} Resin{task.discounts ? " · discounted" : ""}</small></span>
        </label>;
      })}
    </section>;
  })}</div>;
}

export function Dashboard(props: ScreenProps) {
  const { data, controls } = props;
  const { today } = data;
  const ready = data.queue.filter((p) => p.ready);
  const blocked = data.queue.filter((p) => p.estimate.blockers.length);
  const checked = today.tasks.filter((t) => t.checked).length;
  const remaining = resinLeftToday(today);
  const savingResin = controls.pendingKey === "daily-resin";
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
            <div><span><Drop /> Resin left today</span><strong>{remaining} <small>/ {today.budget}</small></strong>
              <progress value={remaining} max={today.budget || 1} aria-label="Resin left today" /></div>
            <button type="button" className="daily-resin-action" aria-busy={savingResin}
              disabled={controls.busy || (!today.resinEmpty && !remaining)}
              aria-label={today.resinEmpty ? "Undo Empty Resin" : "Empty Resin"}
              title={today.resinEmpty ? "Restore today's remaining Resin" : "Set remaining Resin to zero until the 04:00 reset"}
              onClick={() => void controls.mutate(() => props.client.send("PUT", "/api/daily-resin", {
                day: today.day, revision: data.revision, empty: !today.resinEmpty,
              }), today.resinEmpty ? "Today's remaining Resin restored." : "Resin marked empty for today.", "daily-resin")}>
              {savingResin ? <Spinner size={16} /> : today.resinEmpty ? <ArrowCounterClockwise /> : <DropSlash />}
              {today.resinEmpty ? "Undo" : "Empty Resin"}
            </button>
          </div>
          <div className="day-line"><span><CalendarBlank /> Game day · {calendarDate(today.day, true)}</span><span>Resets at 04:00 · {data.settings.serverTimeZone}</span></div>
          {today.tasks.length > 0 ? <>
            <TaskGroups {...props} />
            <div className="panel-note">{today.resinEmpty ? <strong>Resin marked empty until reset. </strong> : checked === today.tasks.length && <strong>All tasks checked today. </strong>}
              {!today.resinEmpty && "Check off runs here. "}Record drops in <button className="text-button" onClick={controls.inventory}>Inventory</button> to update your forecast.
            </div>
          </> : <div className="quiet-day">
            <ListChecks size={37} weight="duotone" />
            <div><h2>{today.resinEmpty ? "Resin marked empty until reset" : data.queue.length ? "No Resin runs today" : "Your farming queue is empty"}</h2>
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
  const { groups, shownIds } = buildMaterialNeedGroups(plan.estimate, data.inventoryItems);
  const remainingBlockers = plan.estimate.blockers.filter((blocker) => {
    if (blocker === primaryBlocker) return false;
    const materialId = outsideResinMaterialId(blocker);
    return !(materialId && shownIds.has(materialId));
  });
  return <div className="plan-details">
    <div className="hero-progress">
      <ProgressMetric label="Level" current={plan.current.level} target={plan.target.level} />
      <ProgressMetric label="Ascension" current={plan.current.ascension} target={plan.target.ascension} visual="ascension" />
      <ProgressMetric label="Normal Attack" current={plan.current.talents[0]} target={plan.target.talents[0]} visual="talent" icon={Sword} />
      <ProgressMetric label="Skill" current={plan.current.talents[1]} target={plan.target.talents[1]} visual="talent" icon={Sparkle} />
      <ProgressMetric label="Burst" current={plan.current.talents[2]} target={plan.target.talents[2]} visual="talent" icon={ShieldChevron} />
      <div className="weapon-metric">
        {toLocalAssetUrl(plan.weapon?.imageUrl) && <img src={toLocalAssetUrl(plan.weapon?.imageUrl)!} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
        <span>Weapon</span><strong>{plan.weapon?.name ?? "Not selected"}</strong>
        {plan.weapon && <small>Lv. {plan.weapon.currentLevel} → {plan.weapon.targetLevel} · R{plan.weapon.refinement}</small>}
      </div>
    </div>
    <MaterialNeeds groups={groups} />
    {plan.status !== "wishlist" && plan.status !== "done" && forecast.hasEstimate && <div className="detail-stats">
      <strong>{forecast.blocker ? "Partial Resin estimate" : "Estimated Resin Needed"} · {formatNumber(plan.estimate.expectedResin)}</strong>
      <span>{budgetDays(plan.estimate.expectedResin, data.settings.resinPerDay)}</span>
      <span>Observed-yield bounds · {formatNumber(plan.estimate.bestResin)}–{formatNumber(plan.estimate.conservativeResin)}</span>
    </div>}
    {remainingBlockers.map((blocker) => <p key={blocker} className="blocker-note">{humanizeBlocker(blocker, data.inventoryItems)}</p>)}
  </div>;
}

function PlanRow({ data, controls, plan, client, move, index }: ScreenProps & {
  plan: ApiQueueItem; move: ((index: number, direction: number, planId: string) => void) | null; index: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const { estimate, status } = plan;
  const forecast = resinForecast(plan);
  const primaryBlocker = forecast.blocker ?? forecast.pendingBoss ?? estimate.blockers[0];
  const pendingKey = controls.pendingKey;
  const isStarting = pendingKey === `action:start:${plan.id}`;
  const isUndoing = pendingKey === `action:undo:${plan.id}`;
  const isReopening = pendingKey === `action:reopen:${plan.id}`;
  const isMoving = pendingKey === `plan:move:${plan.id}`;
  const isDeleting = pendingKey === `plan:delete:${plan.id}`;

  const archived = () => {
    if (window.confirm(`Remove ${plan.name} and its saved plan? Use Mark as done to keep the plan.`)) {
      void controls.mutate(() => client.send("DELETE", `/api/character-plans/${plan.id}`), "Plan removed.", `plan:delete:${plan.id}`);
    }
  };
  const active = index >= 0;
  return <article className={`paper plan-row${isMoving || isDeleting ? " is-pending" : ""}`} aria-label={`${plan.name} plan`}>
    <div className="plan-lead">
      {active && <div className="queue-position">
        <b className="rank">{index + 1}</b>
        {move && <div className="arrange">
          <button aria-label={`Move ${plan.name} up`} disabled={index === 0 || controls.busy} onClick={() => move(index, -1, plan.id)}>{isMoving ? <Spinner size={13} /> : <ArrowUp />}</button>
          <button aria-label={`Move ${plan.name} down`} disabled={index + 1 === data.queue.length || controls.busy} onClick={() => move(index, 1, plan.id)}>{isMoving ? <Spinner size={13} /> : <ArrowDown />}</button>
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
      <button className="text-button details-toggle" aria-expanded={expanded} aria-label={`Details for ${plan.name}`} onClick={() => setExpanded(!expanded)}>
        <CaretRight aria-hidden="true" className={`disclosure-caret${expanded ? " is-open" : ""}`} /> Details</button>
      <span className="plan-level">Lv. {plan.current.level}{active && ` → ${plan.target.level}`}{plan.weapon && ` · ${plan.weapon.name}`}</span>
      <div className="row-buttons">
        {status === "done" ? <>
          <button className="text-button" title="Restore previous progress" disabled={controls.busy} aria-busy={isUndoing || undefined} onClick={() => void controls.action("undo", [plan.id])}>
            {isUndoing && <Spinner size={14} />}Undo completion
          </button>
          <button className="subtle-button" title="Keep achieved progress and set a new goal" disabled={controls.busy} aria-busy={isReopening || undefined} onClick={() => void controls.action("reopen", [plan.id])}>
            {isReopening ? <Spinner size={14} /> : <ArrowCounterClockwise />} Reopen
          </button>
        </> : <>
          <button className="subtle-button" onClick={() => controls.edit(plan)}><PencilSimple />{status === "wishlist" ? "Set goal" : "Edit plan"}</button>
          {status === "queued" && !plan.ready && <button className="subtle-button" disabled={controls.busy} aria-busy={isStarting || undefined} onClick={() => void controls.action("start", [plan.id])}>
            {isStarting ? <Spinner size={14} /> : <Play />} Start
          </button>}
          {active && <ClosePlanButton controls={controls} plan={plan} />}
          <button className="text-button remove-plan" aria-label={`Archive ${plan.name}`} title="Remove plan" disabled={controls.busy} aria-busy={isDeleting || undefined} onClick={archived}>
            {isDeleting ? <Spinner size={14} /> : <Archive />}
          </button>
        </>}
      </div>
    </div>
    <Collapsible open={expanded}>
      <PlanDetails plan={plan} data={data} forecast={forecast} primaryBlocker={primaryBlocker} />
    </Collapsible>
  </article>;
}

export function Planner(props: ScreenProps & { view: PlanView }) {
  const { data, controls, view } = props;
  const all = allPlans(data);
  const readyCount = data.queue.filter((p) => p.ready).length;
  const tabsRef = useRef<HTMLDivElement>(null);
  const [pillStyle, setPillStyle] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [tabMotion, setTabMotion] = useState<{ current: PlanView; slide: "from-right" | "from-left" | "none" }>({
    current: view,
    slide: "none",
  });

  if (tabMotion.current !== view) {
    const previousIndex = planViewOrder.indexOf(tabMotion.current);
    const nextIndex = planViewOrder.indexOf(view);
    setTabMotion({
      current: view,
      slide: nextIndex > previousIndex ? "from-right" : nextIndex < previousIndex ? "from-left" : "none",
    });
  }

  useLayoutEffect(() => {
    const container = tabsRef.current;
    if (!container) return;
    const measure = () => {
      const activeButton = container.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if (!activeButton || activeButton.offsetWidth === 0) return;
      setPillStyle({
        x: activeButton.offsetLeft,
        y: activeButton.offsetTop,
        w: activeButton.offsetWidth,
        h: activeButton.offsetHeight,
      });
    };
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [view, data.queue.length, data.inactivePlans.length]);

  const tabBarStyle: CSSProperties | undefined = pillStyle
    ? ({
      "--tab-pill-x": `${pillStyle.x}px`,
      "--tab-pill-y": `${pillStyle.y}px`,
      "--tab-pill-w": `${pillStyle.w}px`,
      "--tab-pill-h": `${pillStyle.h}px`,
    } as CSSProperties)
    : undefined;

  return <div className="workspace-view planner-page">
    <PageHeader eyebrow="Planner" title="Character plans">
      <div className="heading-actions">
        <button className="subtle-button" onClick={controls.import}><UsersThree /> Import Enka UID</button>
        <button className="gold" onClick={controls.add}><Plus /> Add character</button>
      </div>
    </PageHeader>
    <div className="plan-bar">
      <div
        ref={tabsRef}
        className={`status-tabs${pillStyle ? " has-pill" : ""}`}
        style={tabBarStyle}
        role="group"
        aria-label="Plan views"
      >
        {planViewOrder.map((key) => <button key={key} aria-pressed={view === key} onClick={() => controls.navigate(key)}>
          {key === "queue" ? "Active queue" : states[key].label}
          <span>{key === "queue" ? data.queue.length : all.filter((p) => p.status === key).length}</span>
        </button>)}
      </div>
      <button className="subtle-button close-plan" disabled={!readyCount} onClick={() => controls.review(undefined, true)}>
        <Checks /> Mark ready plans as done ({readyCount})
      </button>
    </div>
    <div className="status-tab-stage">
      <div key={view} className="status-tab-panel" data-slide={tabMotion.slide}>
        <PlanCollection {...props} />
      </div>
    </div>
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
  const move = (index: number, delta: number, planId: string) => {
    const ids = data.queue.map((p) => p.id);
    ids.splice(index + delta, 0, ...ids.splice(index, 1));
    void controls.mutate(() => client.send("PUT", "/api/queue", { mode: "manual", ids }), "Manual queue order saved.", `plan:move:${planId}`).then((ok) => {
      if (ok) collection.ensureVisible(index + delta + 1);
    });
  };
  const isResettingRecommendation = controls.pendingKey === "queue:reset";
  return <>
    <div className="queue-info">
      {inactive ? (view === "done" ? "Reopen to keep achieved progress. Use Undo completion to restore the previous values." : "Set a goal to move a character into the farming queue.")
        : <><span><strong>{data.queueMode === "manual" ? "Manual queue" : "Recommended queue"}</strong> · {reorder ? "Use the arrows to change farming priority. Earlier plans get materials first." : "Order by changes this view only. Return to the unfiltered Active queue to move plans."}</span>
          {view === "queue" && data.queueMode === "manual" && <button className="text-button" disabled={controls.busy} aria-busy={isResettingRecommendation || undefined}
            onClick={() => void controls.mutate(() => client.send("POST", "/api/queue/reset-recommendation"), "Automatic recommendation restored.", "queue:reset")}>
            {isResettingRecommendation ? <Spinner size={14} /> : <ArrowCounterClockwise />} Reset recommendation
          </button>}</>}
    </div>
    <CollectionRegion
      label={view === "done" ? "Completed plans" : view === "wishlist" ? "Wishlist" : "Build queue"}
      model={collection}
      surface="planner"
      loadingSkeleton={<PlanRowsSkeleton count={3} />}
      emptyContent={plans.length ? undefined :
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
  const submitting = controls.busy;
  return <div className="completion-review">
    <p>{bulk ? "Ready plans across your queue have 0 Resin left and no outstanding materials. Uncheck any you haven’t finished in game."
      : "Confirm you’ve reached the targets below in game, even if your saved progress is out of date."}</p>
    {!bulk && plans.length > 1 && <label className="review-search"><MagnifyingGlass /><input type="search"
      aria-label="Find a plan to close" placeholder="Find a character" value={query} onChange={(e) => { setQuery(e.target.value); setSelected([]); }} /></label>}
    <div className="review-options">
      {!visible.length && <p>No matching plans</p>}
      {visible.map((p) => {
        const checked = selected.includes(p.id);
        return <label className={checked ? "is-selected" : ""} key={p.id}>
          {(bulk || plans.length > 1) && <input type={bulk ? "checkbox" : "radio"} name="selection" aria-label={p.name}
            checked={checked} disabled={submitting} onChange={() => setSelected(!bulk ? [p.id] : checked ? selected.filter((id) => id !== p.id) : [...selected, p.id])} />}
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
    <div className="dialog-actions"><button className="gold" disabled={submitting || !selected.length} aria-busy={submitting || undefined}
      onClick={() => void controls.action(bulk ? "complete-ready" : "complete", selected, revision)}>
      {submitting ? <Spinner size={16} /> : <Check />}
      {submitting ? "Completing…" : bulk ? `Mark ${selected.length} as done` : "Confirm done"}
    </button></div>
  </div>;
}

export type CatalogPosition = CollectionSnapshot & { id: string; top: number };

export function CharactersPage({ client, planStatuses, adding, addingCharacterId = null, onAdd, initialPosition, onOpenGuide }: {
  client: Api;
  planStatuses: ReadonlyMap<string, PlanStatus>;
  adding: boolean;
  addingCharacterId?: string | null;
  onAdd: (character: CatalogCharacter) => Promise<void>;
  initialPosition?: CatalogPosition | undefined;
  onOpenGuide?: (position: CatalogPosition) => void;
}) {
  const [rows, setRows] = useState<CatalogCharacter[] | null>(null);
  const [message, setMessage] = useState("");
  const { characterId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const character = rows?.find((row) => row.id === characterId);
  const backToCatalog = () => {
    if (typeof location.state === "string") void navigate(-1);
    else void navigate(pagePaths.Characters, { replace: true });
  };
  const catalog = useRef<HTMLDivElement>(null);
  const origin = useRef(initialPosition);
  useLayoutEffect(() => {
    const scroller = catalog.current?.closest<HTMLElement>(".content");
    if (scroller) scroller.scrollTop = characterId ? 0 : origin.current?.top ?? 0;
    if (!characterId && rows && origin.current) {
      document.getElementById(`guide-${origin.current.id}`)?.focus({ preventScroll: true });
    }
  }, [characterId, rows]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const list = await client.get<CatalogCharacter[]>("/api/catalog/characters");
        if (alive) {
          setRows(catalogCharacters(list));
          setMessage("");
        }
      } catch {
        if (alive) setMessage("Could not load the character catalog.");
      }
    };
    void load();
    return () => { alive = false; };
  }, [client]);
  const sortOptions: CollectionSortOption<CatalogCharacter>[] = [
    { value: "featured", label: "Prerelease first", compare: (a, b) =>
      Number(b.releaseState === "prerelease") - Number(a.releaseState === "prerelease") || releaseSortOptions[0]!.compare(a, b) },
    ...catalogSort,
  ];
  const collection = useCollection(rows ?? [], {
    searchText: (row) => `${row.name} ${releaseLabel(row)}`,
    sortOptions,
    filterOptions: catalogFilters,
    defaultSort: "featured",
    batchSize: 15,
    initial: initialPosition,
  });
  const planAction = (row: CatalogCharacter, style: "subtle-button" | "gold") => {
    const status = planStatuses.get(row.id);
    if (status) return <Status status={status} />;
    const isThisAdding = adding && addingCharacterId === row.id;
    return <button type="button" className={`${style} character-plan-button`} disabled={adding}
      aria-busy={isThisAdding || undefined}
      aria-label={`Add to plan: ${row.name}`} onClick={() => void onAdd(row)}>
      {isThisAdding ? <Spinner size={14} /> : <Plus weight="bold" aria-hidden="true" />}
      {isThisAdding ? "Adding…" : "Add to plan"}
    </button>;
  };
  return <><div ref={catalog} className="workspace-view catalog-page" hidden={!!characterId}>
    <PageHeader eyebrow="Characters" title="Character catalog">
      <div className="catalog-header-meta">
        {rows && <span className="catalog-count"><UsersThree />{rows.length} characters · {rows.filter((r) => r.releaseState === "prerelease").length} prerelease</span>}
      </div>
    </PageHeader>
    {message && <p role="status">{message}</p>}
    {!rows ? !message && (
      <div className="catalog-loading-state" role="status" aria-live="polite" aria-label="Loading characters">
        <CharacterGridSkeleton count={10} withToolbar />
      </div>
    ) : <CollectionRegion label="Characters" model={collection} surface="roster" loadingSkeleton={<CharacterGridSkeleton count={5} />}>
      <div className="portrait-grid">{collection.items.map((row) => <article className={`paper catalog-portrait ${row.releaseState}`} key={row.id}>
        <div className="catalog-splash character-theme" data-element={row.element?.toLowerCase()}>
          <CharacterSplash artUrl={row.artUrl} lazy />
        </div>
        <h2>{row.name}</h2><span className={`source-badge ${row.releaseState}`}>{releaseLabel(row)}</span>
        {row.releaseState === "prerelease" && <small>Data may change</small>}
        <Link className="catalog-guide-trigger" id={`guide-${row.id}`} to={guidePath(row.id)} state={location.key}
          aria-label={`View ${row.name} material guide`} onClick={(event) => {
            if (!isPlainClick(event)) return;
            const { query, sortValue, activeFilterValues, visibleCount } = collection;
            const top = event.currentTarget.closest<HTMLElement>(".content")?.scrollTop ?? 0;
            origin.current = { id: row.id, top, query, sortValue, activeFilterValues, visibleCount };
            onOpenGuide?.(origin.current);
          }}><span aria-hidden="true"><ArrowUpRight weight="bold" /></span></Link>
        <footer className="catalog-plan-action">{planAction(row, "subtle-button")}</footer>
      </article>)}</div>
    </CollectionRegion>}
  </div>{characterId && !character && (rows || message
    ? <div className="paper quiet-day"><div><h1>{message || "Character not found"}</h1>
        <Link to={pagePaths.Characters} replace>Back to characters</Link>
      </div></div>
    : <div role="status" aria-label="Loading character"><Spinner /></div>)}
  {character && <MaterialGuide key={character.id} character={character} client={client} onBack={backToCatalog}
    planAction={planAction(character, "gold")} />}</>;
}
