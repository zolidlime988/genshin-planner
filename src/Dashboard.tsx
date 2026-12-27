import { WORLD_LEVEL_MASTER_V2 } from "./domain/rates";
import { Fragment, useState } from "react";
import {
  ArrowCounterClockwise, ArrowRight, CalendarBlank, CaretRight, ChartDonut, CheckCircle,
  Clock, Drop, DropSlash, Info, ListChecks, WarningCircle, type Icon,
} from "@phosphor-icons/react";
import { BlockerSummary } from "./BlockerSummary";
import { ClosePlanButton, MaterialAssetImage, Portrait, Status } from "./PresentationParts";
import { allPlans, budgetDays, formatNumber, resinForecast } from "./presentation";
import { statuses } from "./navigation";
import type { ScreenProps } from "./PlanViews";
import { activityName, calendarDate, planStatusLabels, taskPriority } from "./shared/activity";
import type { BootstrapResponse, PlanStatus } from "./shared/api";
import { resinLeftToday } from "./shared/daily-resin";
import { Spinner } from "./ui/Loading";
import { useHeightMotion } from "./ui/motion";
import "./dashboard.css";

function TaskGroups({ data, client, controls }: ScreenProps) {
  const { today } = data;
  const plans = allPlans(data);
  const ids = new Set(today.tasks.map((task) => task.planId));
  const groups = [...plans.filter((p) => ids.has(p.id)).map((p) => p.id), ...[...ids].filter((id) => !plans.some((p) => p.id === id))];
  return <div className="task-groups">{groups.map((id) => {
    const plan = plans.find((p) => p.id === id);
    const tasks = today.tasks.filter((t) => t.planId === id).sort((a, b) => taskPriority(a) - taskPriority(b));
    return <section className="task-group" key={id}>
      <div className="task-identity">
        {plan && <Portrait plan={plan} />} <h3>{plan?.name ?? tasks[0]?.characterName}</h3>
        {plan && <Status status={plan.status} />}
      </div>
      {tasks.map((task) => {
        const isPending = controls.pendingKey === `task:${task.id}`;
        const elite = task.kind === "eliteBoss" && task.elite;
        const canRecord = elite && data.eliteMaterials?.some(item => item.kind === "boss-drop" && item.materialId === elite.bossMaterialId);
        return <Fragment key={task.id}><label className={`farm-task${task.checked ? " is-checked" : ""}${isPending ? " is-pending" : ""}`} aria-busy={isPending || undefined}>
          <input type="checkbox" aria-label={`Done today · ${plan?.name ?? task.characterName} · ${task.materialName}`} checked={task.checked}
            disabled={controls.busy && !isPending} aria-disabled={isPending || undefined} onChange={(event) => {
              if (controls.busy) return;
              const checked = event.target.checked;
              if (checked && canRecord) return controls.recordEliteDrops(task);
              if (checked && task.kind === "weeklyBoss") {
                const boss = data.weekly.bosses.find((row) => row.sourceId === task.sourceId);
                if (boss) return controls.recordDrops(boss, task.id);
              }
              void controls.mutate(() => client.send("PUT", "/api/daily-tasks", { day: today.day, id: task.id, checked, revision: data.revision }),
                !checked && task.eliteDrops ? "Task undone. Recorded drops and samples removed."
                  : !checked && task.drops ? "Weekly claim undone. Recorded drops removed from Inventory." : "", `task:${task.id}`);
            }} />
          <MaterialAssetImage src={task.imageUrl} materialId={task.materialId} />
          <div>
            <strong>{task.materialName}{isPending && <Spinner size={13} className="inline-action-spinner" />}</strong>
            <small>{activityName(task)}</small>
          </div>
          <span>{task.runs} {task.runs === 1 ? "run" : "runs"}<small>{task.resin} Resin{task.discounts ? " · discounted" : ""}</small></span>
        </label>
        {elite && task.checked && (canRecord || task.eliteDrops) && <div className="elite-receipt">
          {task.eliteDrops ? <span>WL {elite.worldLevel} · {task.eliteDrops.boss.reduce((a, b) => a + b, 0)} boss materials
            {task.eliteDrops.gems.length > 0 && " + gems"} · {task.eliteDrops.share ? "Shared" : "Private"}</span>
            : <button type="button" className="text-button" disabled={controls.busy}
              onClick={() => controls.recordEliteDrops(task)} aria-label={`Add drops · ${task.materialName}`}>Add drops</button>}
        </div>}
        </Fragment>;
      })}
    </section>;
  })}</div>;
}

function DailyMetric({ icon: Symbol, label, value, total }: {
  icon: Icon; label: string; value: number; total: number;
}) {
  return <div className="daily-metric">
    <span><Symbol size={19} weight="duotone" aria-hidden="true" />{label}</span>
    <strong><b key={value}>{value}</b> <small>/ {total}</small></strong>
    <progress value={value} max={total || 1} aria-label={label} />
  </div>;
}

function DailySummary({ data: { today, revision }, controls, client }: ScreenProps) {
  const checked = today.tasks.filter((t) => t.checked).length;
  const remaining = resinLeftToday(today);
  const saving = controls.pendingKey === "daily-resin";
  return <header className="summary-banner">
    <span className="game-date"><CalendarBlank weight="duotone" /> Game day · {calendarDate(today.day, true)}</span>
    <h1>Today’s farming</h1>
    <div className="daily-summary">
      <DailyMetric icon={ListChecks} label="Tasks checked" value={checked} total={today.tasks.length} />
      <DailyMetric icon={Drop} label="Resin left today" value={remaining} total={today.budget} />
      <button type="button" className="daily-resin-action" aria-busy={saving}
        disabled={(controls.busy && !saving) || (!today.resinEmpty && !remaining)} aria-disabled={saving || undefined}
        aria-label={today.resinEmpty ? "Undo Empty Resin" : "Empty Resin"}
        title={today.resinEmpty ? "Restore today's remaining Resin" : "Set remaining Resin to zero until the 04:00 reset"}
        onClick={() => void controls.mutate(() => client.send("PUT", "/api/daily-resin", {
          day: today.day, revision, empty: !today.resinEmpty,
        }), today.resinEmpty ? "Today's remaining Resin restored." : "Resin marked empty for today.", "daily-resin")}>
        {saving ? <Spinner /> : today.resinEmpty ? <ArrowCounterClockwise /> : <DropSlash />}
        {today.resinEmpty ? "Undo" : "Empty Resin"}
      </button>
    </div>
  </header>;
}

function PlanOverview({ data, controls }: Pick<ScreenProps, "data" | "controls">) {
  const plans = allPlans(data);
  const breakdown = statuses.map((status) => ({ status, count: plans.filter((p) => p.status === status).length }));
  const [highlight, setHighlight] = useState<PlanStatus | null>(null);
  const selected = breakdown.find((item) => item.status === highlight);
  const percent = 100 / Math.max(1, plans.length);
  return <section className="paper overview">
    <div className="panel-heading">
      <h2><ChartDonut weight="duotone" /> Plan overview</h2>
      <button className="text-button" onClick={() => controls.navigate("queue")}>Manage plans <ArrowRight /></button>
    </div>
    <div className="plan-breakdown">
      <div className="plan-chart" aria-hidden="true">
        <svg viewBox="0 0 100 100" fill="none" strokeWidth="11">
          <circle cx="50" cy="50" r="44" stroke="var(--line)" />
          {breakdown.map(({ status, count }, index) => {
            const start = breakdown.slice(0, index).reduce((sum, row) => sum + row.count, 0);
            return <circle key={status} className={status} cx="50" cy="50" r="44" pathLength={100}
              stroke="var(--dot)" strokeDasharray={[count * percent, 100].join(" ")} strokeDashoffset={-start * percent}
              opacity={!highlight || highlight === status ? 1 : .25} />;
          })}
        </svg>
        <div key={highlight ?? "total"}>
          <strong>{selected?.count ?? plans.length}</strong>
          {selected ? planStatusLabels[selected.status] : plans.length === 1 ? "Plan" : "Plans"}
        </div>
      </div>
      <div className="plan-legend">
        {breakdown.map(({ status, count }) => <button key={status} aria-label={[planStatusLabels[status], count].join(" ")} onClick={() => controls.navigate(status)}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") setHighlight(status); }}
          onPointerLeave={() => setHighlight(null)}
          onFocus={() => setHighlight(status)} onBlur={() => setHighlight(null)}>
          <Status status={status} /><strong key={count}>{count}</strong><CaretRight />
        </button>)}
      </div>
    </div>
    <button className="primary" disabled={!data.queue.length} onClick={() => controls.review()}>
      <CheckCircle weight="bold" /> Mark plan as done
    </button>
  </section>;
}

function Estimate({ data }: { data: BootstrapResponse }) {
  const { queue, estimates: { expectedResin } } = data;
  const lastDate = queue.map((p) => p.estimate.completionDate).sort().at(-1);
  const blocked = queue.some((p) => p.estimate.blockers.length);
  const forecasts = queue.map(resinForecast);
  const incomplete = forecasts.some((forecast) => forecast.blocker);
  const includesBossEstimates = forecasts.some((forecast) => forecast.hasEstimate && forecast.pendingBoss);
  const known = !incomplete || expectedResin > 0;
  return <section className="paper runway-estimate">
    <h2><Drop weight="duotone" /> Estimated Resin Needed</h2>
    <strong key={expectedResin}>{known ? formatNumber(expectedResin) : "Unknown"}</strong>
    {known && <span>{budgetDays(expectedResin, data.settings.resinPerDay)}</span>}
    {includesBossEstimates && <p>Includes estimates based on boss material types.</p>}
    {incomplete && <p>Some material costs are unavailable.</p>}
    {queue.length > 0 && <p className={`forecast-note${blocked ? " is-blocked" : ""}`}>
      {blocked ? <Info /> : <CalendarBlank />}
      {blocked ? "Forecast blocked by outstanding items" : queue.every((p) => p.ready)
        ? "All queued plans are ready for review" : `Forecast through ${calendarDate(lastDate ?? "")}`}
    </p>}
  </section>;
}

export function Dashboard(props: ScreenProps) {
  const { data, controls } = props;
  const { today } = data;
  const taskPanel = useHeightMotion();
  const ready = data.queue.filter((p) => p.ready);
  const blocked = data.queue.filter((p) => p.estimate.blockers.length);
  const upcoming = data.queue.map((p) => p.estimate.canStartDate).filter((d) => d > today.day).sort()[0];
  return <div className="workspace-view today-page">
    <DailySummary {...props} />
    {!WORLD_LEVEL_MASTER_V2[data.settings.worldLevel]?.active && <div className="warning-banner"><WarningCircle /> World Level {data.settings.worldLevel} rates not configured. WL10–11 remain inactive until verified rates are available.</div>}
    <div className="today-layout">
      <div className="today-work">
        <section className="paper today-checklist" aria-label="Today's tasks">
          <div className="panel-heading">
            <h2><ListChecks weight="duotone" /> Daily tasks</h2>
            <span className="reset-time"><Clock /> Resets at 04:00 · {data.settings.serverTimeZone}</span>
          </div>
          <div ref={taskPanel}>
            <div className="daily-content">
              {today.tasks.length > 0 ? <>
                <TaskGroups {...props} />
                <div className="panel-note">{today.resinEmpty ? <strong>Resin marked empty until reset. </strong> : today.tasks.every((task) => task.checked) && <strong>All tasks checked today. </strong>}
                  {today.tasks.some((task) => task.kind === "weeklyBoss" || task.kind === "eliteBoss")
                    ? "Enter boss drops when checking a task. Record other drops in "
                    : `${today.resinEmpty ? "" : "Check off runs here. "}Record drops in `}
                  <button className="text-button" onClick={controls.inventory}>Inventory</button> to update your forecast.
                </div>
              </> : <div className="quiet-day" key={today.resinEmpty ? "empty" : "quiet"}>
                <img src="/assets/travel-journal.webp" width="144" height="96" alt="" />
                <div><h3>{today.resinEmpty ? "Resin marked empty until reset" : data.queue.length ? "No Resin runs today" : "Your farming queue is empty"}</h3>
                  <p>{upcoming ? `Next available run · ${calendarDate(upcoming, true)}` : blocked.length ? "Review the outstanding items below."
                    : ready.length ? "Review the ready plans below or set another goal in Planner." : "Set a character or weapon goal in Planner to see daily tasks."}</p>
                  {!ready.length && !blocked.length && <button className="text-button" onClick={() => controls.navigate("queue")}>Open Planner <ArrowRight /></button>}
                </div>
              </div>}
            </div>
          </div>
        </section>
        {ready.length > 0 && <section className="paper review-list">
          <div className="panel-heading">
            <h2><CheckCircle weight="duotone" /> Ready to mark done <small>{ready.length}</small></h2>
            {ready.length > 4 && <button className="text-button" onClick={() => controls.navigate("queue")}>View all in Planner <ArrowRight /></button>}
          </div>
          {ready.slice(0, 4).map((plan) => <div className="review-row" key={plan.id}>
            <Portrait plan={plan} /><div><h3>{plan.name}</h3><Status status={plan.status} /></div>
            <ClosePlanButton plan={plan} controls={controls} />
          </div>)}
        </section>}
        {blocked.length > 0 && <section className="paper review-list blockers-list">
          <div className="panel-heading">
            <h2><WarningCircle weight="duotone" /> Blocked plans <small>{blocked.length}</small></h2>
            <button className="text-button" onClick={() => controls.navigate("queue")}>Review in Planner <ArrowRight /></button>
          </div>
          {blocked.slice(0, 3).map((plan) => <BlockerSummary plan={plan} inventory={data.inventoryItems} dashboard key={plan.id} />)}
        </section>}
      </div>
      <aside className="today-rail">
        <PlanOverview data={data} controls={controls} />
        <Estimate data={data} />
      </aside>
    </div>
  </div>;
}
