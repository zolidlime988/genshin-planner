import { ArrowCounterClockwise, CalendarStar, Check, CheckCircle, Clock, Drop, Info, LockSimple, Plus } from "@phosphor-icons/react";
import { useLayoutEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import { InfiniteScrollFooter } from "./CollectionControls";
import { addDays } from "./domain/scheduler";
import { trounceLevels } from "./domain/rates";
import { Dropdown } from "./ui/Dropdown";
import type { ScreenProps } from "./PlanViews";
import { MaterialAssetImage, Portrait } from "./PresentationParts";
import { compareText } from "./presentation";
import { calendarDate } from "./shared/activity";
import type { BootstrapResponse, WeeklyBoss } from "./shared/api";
import { resinLeftToday } from "./shared/daily-resin";
import { conversionCount, nextClaimCost, possibleRewards, weeklyNeeds } from "./shared/weekly";
import { Skeleton, Spinner } from "./ui/Loading";
import { useListMotion } from "./ui/motion";
import { StatusPanel, StatusTabs } from "./ui/StatusTabs";
import { BossPortrait, EditWeeklyInventory } from "./WeeklyDrops";
import { Tooltip } from "./ui/Tooltip";
import { useCollection } from "./useCollection";
import "./weekly-bosses.css";

const monthDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

function WeekHeader({ data }: { data: BootstrapResponse }) {
  const { settings, weekly } = data;
  const { start, reset, discountsLeft, discountedCost, standardCost } = weekly;
  const limit = settings.weeklyDiscountedClaims;
  return <>
    <header className="page-header weekly-heading">
      <h1>This week <span>{monthDay.formatRange(new Date(start), new Date(addDays(reset, -1)))}</span></h1>
      <span title={settings.serverTimeZone}><CalendarStar aria-hidden="true" />Resets {calendarDate(reset, true)} · 04:00</span>
    </header>
    <div className="discount-bar">
      {limit > 0 && <div className="discount-slots" aria-hidden="true">
        {Array.from({ length: limit }, (_, i) => {
          const used = i < limit - discountsLeft;
          return <span key={i} className={used ? "used" : ""}>
            {used ? <Check weight="bold" /> : <Drop weight="duotone" />}
          </span>;
        })}
      </div>}
      <strong aria-live="polite">{limit ? `${discountsLeft} of ${limit} discounts left` : "No weekly discounts"}</strong>
      <Tooltip label="How weekly discounts work" heading="Weekly rewards"
        content={`One reward per boss each week. Discounts apply in claim order across all bosses (${discountedCost} instead of ${standardCost} Resin). Resets Monday at 04:00 in ${settings.serverTimeZone}.`}>
        <Info size={16} />
      </Tooltip>
      <span className="discount-price"><Drop weight="duotone" aria-hidden="true" /><b>{nextClaimCost(weekly)}</b> Resin per run</span>
    </div>
  </>;
}

type Need = ReturnType<typeof weeklyNeeds>[number];
function MaterialRow({ need: { plan, drop, required, missing } }: { need: Need }) {
  const covered = required - missing;
  const converted = conversionCount(plan.estimate.weeklyConversions, drop.materialId);
  return <li className="boss-need">
    <div className="boss-character"><Portrait plan={plan} /><strong>{plan.name}</strong></div>
    <div className="boss-material">
      <MaterialAssetImage src={drop.imageUrl} materialId={drop.materialId} />
      <div>
        <strong>{drop.name}</strong>
        <div className="boss-quantity">
          <span><b>{covered}</b> / {required}</span>
          {missing > 0 ? <span>{missing} left</span> : <span className="covered">Ready</span>}
        </div>
        <progress aria-label={`${plan.name} · ${drop.name}`} max={required} value={covered} />
        {converted > 0 && <span className="stock-caption">{covered - converted} direct · {converted} to convert</span>}
      </div>
    </div>
  </li>;
}

function BossFooter({ boss, data, client, controls }: ScreenProps & { boss: WeeklyBoss }) {
  const { today, weekly, revision } = data;
  const { claim, sourceId } = boss;
  const key = `weekly:${sourceId}`;
  const saving = controls.pendingKey === key;
  const cost = nextClaimCost(weekly);
  const scheduled = today.tasks.find((task) => task.kind === "weeklyBoss" && task.sourceId === sourceId);
  const plannedCost = scheduled?.resin ?? cost;
  const blocked = !claim && resinLeftToday(today) < cost;
  if (claim) return <footer className="plan-actions boss-actions">
    {claim.drops ? <div className="boss-receipt" role="group" aria-label="Added to Inventory">
      {claim.drops.map(({ materialId, quantity }) => {
        const drop = boss.drops.find((item) => item.materialId === materialId);
        const name = drop?.name ?? materialId;
        return <Tooltip key={materialId} label={`${name} × ${quantity}`} content={`${name} × ${quantity} added to Inventory. Undo removes this amount.`}>
          <MaterialAssetImage materialId={materialId} src={drop?.imageUrl ?? null} />×{quantity}
        </Tooltip>;
      })}
    </div> : boss.drops.length > 0 && <button className="subtle-button" disabled={controls.busy}
      aria-label={`Add drops · ${boss.name}`} onClick={() => controls.recordDrops(boss)}>
      <Plus /> Add drops
    </button>}
    <button type="button" className="text-button" aria-busy={saving}
      aria-label={`Undo · ${boss.name}`} aria-disabled={saving || undefined} disabled={controls.busy && !saving}
      onClick={() => void controls.mutate(() => client.send("PUT", "/api/weekly-bosses", {
        revision, day: today.day, sourceId, checked: false,
      }), claim.drops ? "Weekly claim undone. Recorded drops removed from Inventory." : "Weekly claim undone.", key)}>
      {saving ? <Spinner /> : <ArrowCounterClockwise />} Undo
    </button>
  </footer>;
  return <footer className="plan-actions boss-actions">
    <span className="boss-price">
      <Drop weight="duotone" />{plannedCost} Resin
      {plannedCost !== cost && <Tooltip label="Resin cost in queue order"
        content={`Planned cost in queue order. Claim this boss next to use a discount and spend ${cost} Resin.`}>
        <Info size={16} />
      </Tooltip>}
    </span>
    <button type="button" className="subtle-button close-plan" aria-label={`Mark task done · ${boss.name}`}
      disabled={blocked || controls.busy} onClick={() => controls.recordDrops(boss)}>
      {blocked ? <LockSimple /> : <CheckCircle />} {blocked ? "Not enough Resin" : "Mark task done"}
    </button>
  </footer>;
}

type BossEntry = { boss: WeeklyBoss; needs: Need[] };

function BossRate({ boss, data, client, controls }: ScreenProps & { boss: WeeklyBoss }) {
  const { rate, sourceId } = boss;
  if (rate === undefined) return null;
  if (!rate) return <div className="boss-rate">No talent rate at this level</div>;
  const levels = trounceLevels(data.settings.adventureRank);
  const key = `boss-level:${sourceId}`;
  return <div className="boss-rate">
    {rate.kind === "andrius" ? <strong>Lv. {rate.bossLevel} · WL {data.settings.worldLevel}</strong> :
      <Dropdown variant="compact" ariaLabel={`Domain level · ${boss.name}`} menuMinWidth={175}
        value={rate.automatic ? "auto" : String(rate.bossLevel)} disabled={controls.busy}
        loading={controls.pendingKey === key} options={[
          { value: "auto", label: `Auto · Lv. ${levels.at(-1)?.bossLevel}`, description: "Highest unlocked level" },
          ...levels.map(({ bossLevel }) => ({ value: String(bossLevel), label: `Lv. ${bossLevel}` })),
        ]}
        onChange={value => void controls.mutate(() => client.send("PATCH", "/api/settings", {
          weeklyDomainLevel: { sourceId, level: value === "auto" ? null : Number(value), revision: data.revision },
        }), "Weekly domain level saved. Forecast updated.", key)} />}
    <span>{rate.mean} {rate.mean === 1 ? "drop" : "drops"} / claim</span>
  </div>;
}

function BossGrid({ entries, focus, ...props }: ScreenProps & { entries: BossEntry[]; focus: string }) {
  const list = useListMotion<HTMLDivElement>();
  const model = useCollection(entries, {
    defaultSort: "queue", sortOptions: [], searchText: ({ boss }) => boss.name,
    initial: { query: "", activeFilterValues: [], sortValue: "queue",
      visibleCount: Math.max(10, entries.findIndex(({ boss }) => boss.sourceId === focus) + 1) },
  });
  useLayoutEffect(() => {
    if (!focus) return;
    const card = document.getElementById(`boss-${focus}`);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView?.({ block: "nearest" });
  }, [focus]);
  return <>
    <div ref={list} className="boss-grid" id={model.scrollId}>
      {model.items.map(({ boss, needs }) => <article key={boss.sourceId} tabIndex={-1}
        id={`boss-${boss.sourceId}`} className="paper boss-card" aria-label={boss.name}>
        <header className="boss-banner">
          {boss.artwork && <BossPortrait key={boss.artwork} src={boss.artwork} />}
          <div>
            <h2>{boss.name}</h2>
            <BossRate boss={boss} {...props} />
            {boss.drops.length > 0 && <EditWeeklyInventory boss={boss} onEdit={props.controls.editWeeklyInventory} disabled={props.controls.busy} />}
            {boss.claim && <div className="boss-status">
              <strong className="boss-claimed"><CheckCircle weight="fill" />Claimed this week</strong>
              <span className="boss-next"><Clock />Next · {monthDay.format(new Date(props.data.weekly.reset))}</span>
            </div>}
          </div>
        </header>
        {needs.length > 0
          ? <ul className="boss-needs">{needs.map((need) =>
            <MaterialRow key={`${need.plan.id}:${need.drop.materialId}`} need={need} />)}</ul>
          : <ul className="boss-drops" aria-label="Possible rewards">
            {possibleRewards(boss).map((drop) => <li key={drop.materialId}>
              <MaterialAssetImage src={drop.imageUrl} materialId={drop.materialId} />{drop.name}
            </li>)}
          </ul>}
        <BossFooter boss={boss} {...props} />
      </article>)}
    </div>
    <InfiniteScrollFooter model={model} label="Weekly bosses" surface="weekly"
      loadingSkeleton={<div className="boss-grid"><Skeleton height={200} radius={16} /><Skeleton height={200} radius={16} /></div>} />
  </>;
}

export function WeeklyBosses(props: ScreenProps) {
  const { data } = props;
  const state: unknown = useLocation().state;
  const [all, setAll] = useState(false);
  const entries = data.weekly.bosses.map((boss) => {
    const needs = weeklyNeeds(boss, data.queue);
    const outstanding = needs.find(need => need.missing > 0);
    const priority = outstanding ? data.queue.indexOf(outstanding.plan) : data.queue.length;
    return { boss, needs, priority };
  });
  const planned = entries.filter(({ needs }) => needs.length);
  const byName = (a: BossEntry, b: BossEntry) => compareText(a.boss.name, b.boss.name);
  const visible = all ? entries.sort(byName) : planned.sort((a, b) =>
    Number(!!a.boss.claim) - Number(!!b.boss.claim) || a.priority - b.priority || byName(a, b));
  return <div className="workspace-view weekly-page">
    <WeekHeader data={data} />
    <div className="weekly-switch">
      <StatusTabs label="Show weekly bosses" active={all ? "all" : "plans"}>
        <button type="button" aria-pressed={!all} aria-description={String(planned.length)} onClick={() => setAll(false)}>
          In my plans <span aria-hidden="true">{planned.length}</span>
        </button>
        <button type="button" aria-pressed={all} aria-description={String(entries.length)} onClick={() => setAll(true)}>
          All bosses <span aria-hidden="true">{entries.length}</span>
        </button>
      </StatusTabs>
    </div>
    <StatusPanel index={Number(all)}>
      {visible.length ? <BossGrid {...props} entries={visible} focus={!all && typeof state === "string" ? state : ""} />
        : <div className="paper weekly-empty">
          <CalendarStar size={36} weight="duotone" />
          <h2>{all ? "No weekly bosses available" : "No weekly bosses in your plans"}</h2>
          {all ? <p>Weekly challenges will appear when their rewards are confirmed.</p>
            : <button className="subtle-button" onClick={() => setAll(true)}>Show all bosses</button>}
        </div>}
    </StatusPanel>
  </div>;
}
