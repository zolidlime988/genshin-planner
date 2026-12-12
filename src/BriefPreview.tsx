import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowCounterClockwise, ArrowRight, Backpack, CalendarBlank, CaretDown, CheckCircle, Clock, Drop, ListChecks,
} from "@phosphor-icons/react";

import { MaterialAssetImage, PortraitImage } from "./PresentationParts";
import { pagePaths } from "./navigation";
import type { BootstrapResponse } from "./shared/api";
import { morningBrief, planReviewPath, type Brief } from "./shared/brief";
import { useHeightMotion } from "./ui/motion";
import "./brief-preview.css";

type Day = BootstrapResponse["today"];

// A self-contained example also works for a first visit with an empty queue.
function sampleBrief(data: BootstrapResponse) {
  const character = data.queue[0];
  const plan = { id: "sample", name: character?.name ?? "Traveler", imageUrl: character?.imageUrl ?? null, status: "in-progress" as const };
  const day = data.today.day;
  const task = { planId: plan.id, day, imageUrl: null, discounts: 0 };
  const today: Day = {
    day, spent: 40, budget: 180, resinEmpty: false,
    tasks: [
      { ...task, id: "exp", kind: "experienceLey", sourceId: "revelation", materialId: "character-xp",
        materialName: "Hero’s Wit", runs: 2, resin: 40, checked: true },
      { ...task, id: "mora", kind: "moraLey", sourceId: "wealth", materialId: "mora",
        materialName: "Mora", runs: 3, resin: 60, checked: false },
    ],
  };
  return { today, queue: [plan] };
}

function BriefHeader({ brief }: { brief: Brief }) {
  return (
    <header className="brief-cover">
      <div className="brief-brand">
        <img src="/assets/resin-runway-icon.svg?v=3#header" width="25" height="25" alt="Resin Runway" />
        Morning Brief
      </div>
      <h3>Today’s farming</h3>
      <div className="brief-metrics" aria-live="polite" aria-atomic="true">
        {brief.metrics.map((metric, index) => (
          <div key={metric.label}>
            <div>
              {index ? <Drop weight="duotone" aria-hidden /> : <ListChecks weight="bold" aria-hidden />}
              {metric.label}
            </div>
            <strong>{metric.value} <span>/ {metric.total}</span></strong>
            <div className="brief-gauge" aria-hidden>
              <span style={{ transform: "scaleX(" + metric.percent / 100 + ")" }} />
            </div>
          </div>
        ))}
      </div>
      <div className="brief-day">
        <time dateTime={brief.date}><CalendarBlank aria-hidden />Game day · {brief.day}</time>
        <span><Clock aria-hidden />{brief.reset}</span>
      </div>
    </header>
  );
}

const initialRows = 2;

function BriefTasks({ brief, toggle }: { brief: Brief; toggle: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const hidden = brief.rows.length - initialRows;
  return (
    <>
      {brief.groups.map((group) => {
        const rows = expanded ? group.rows : group.rows.filter((row) => row.index < initialRows);
        if (!rows.length) return null;
        return <section className="brief-group" key={group.id}>
          <div className="brief-identity">
            <PortraitImage src={group.portrait} />
            <strong>{group.character}</strong>
            {group.badge && (
              <b style={{ color: group.badge.color, background: group.badge.background }}>{group.badge.label}</b>
            )}
          </div>
          {rows.map((row) => (
            <button type="button" className="brief-task" data-checked={row.checked} key={row.id}
              aria-label={row.button + " · " + row.material + " · " + group.character}
              aria-describedby={`brief-source-${row.index} brief-cost-${row.index} preview-note`}
              onClick={() => toggle(row.id)}>
              <MaterialAssetImage src={row.icon} materialId={row.materialId} />
              <span>
                <strong>{row.material}</strong>
                <small id={`brief-source-${row.index}`}>{row.activity}{row.discounted && " · Discounted"}</small>
                <b>{row.checked ? <ArrowCounterClockwise aria-hidden /> : <CheckCircle aria-hidden />}{row.button}</b>
              </span>
              <span className="brief-cost" id={`brief-cost-${row.index}`}><strong>{row.runs}</strong><small>{row.resin}</small></span>
            </button>
          ))}
        </section>;
      })}
      {hidden > 0 && (
        <button type="button" className="brief-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer tasks" : "Show " + hidden + (hidden === 1 ? " more task" : " more tasks")}
          <CaretDown size={15} aria-hidden />
        </button>
      )}
      {brief.showEmpty && (
        <div className="brief-empty">
          {!brief.rows.length && <img src="/assets/travel-journal.webp" alt="" width="99" height="66" />}
          <div>
            <strong>{brief.emptyTitle}</strong>
            {brief.emptyLink ? (
              <Link to={brief.emptyLink.path}>{brief.emptyLink.label} <ArrowRight aria-hidden /></Link>
            ) : <p>{brief.emptyHint}</p>}
          </div>
        </div>
      )}
      {expanded && brief.more > 0 && <p className="brief-more">+{brief.more} more on Dashboard</p>}
    </>
  );
}

// Preview controls edit a disposable copy. No client or Dashboard mutation handlers enter this component.
export function BriefPreview({ data }: { data: BootstrapResponse }) {
  const [sample, setSample] = useState(false);
  const [draft, setDraft] = useState<{ day: Day; recent?: string }>();
  const body = useHeightMotion();
  const source = sample ? sampleBrief(data) : data;
  const day = draft?.day ?? source.today;
  const today = day.resinEmpty ? { ...day, tasks: day.tasks.filter((t) => t.checked) } : day;
  const queue = draft ? source.queue.map((plan) =>
    plan.status === "queued" && day.tasks.some((t) => t.planId === plan.id && t.checked)
      ? { ...plan, status: "in-progress" as const }
      : plan,
  ) : source.queue;
  const brief = morningBrief({ today, queue, settings: data.settings }, draft?.recent);

  function toggle(id: string) {
    const task = day.tasks.find((t) => t.id === id);
    if (!task) return;
    const spent = Math.max(0, day.spent + (task.checked ? -task.resin : task.resin));
    const tasks = day.tasks.map((t) => t.id === id ? { ...t, checked: !t.checked } : t);
    setDraft({ day: { ...day, spent, tasks }, recent: id });
  }

  return (
    <aside className="brief-preview paper" aria-label="LINE message preview">
      <div className="preview-heading">
        <h2>Message preview</h2>
        <div className="preview-modes" data-sample={sample} role="group" aria-label="Preview content">
          {[false, true].map((mode) => (
            <button type="button" key={String(mode)} aria-pressed={sample === mode}
              onClick={() => { if (mode !== sample) { setDraft(undefined); setSample(mode); } }}>
              {mode ? "Sample" : "Today"}
            </button>
          ))}
        </div>
      </div>
      <article>
        <BriefHeader brief={brief} />
        <div ref={body}>
          <div>
            <div key={sample ? "sample" : "today"} className="brief-content">
              <BriefTasks brief={brief} toggle={toggle} />
            </div>
            <div className="preview-actions">
              {brief.resinButton && (
                <button data-action="resin" type="button" aria-describedby="preview-note"
                  onClick={() => setDraft({ ...draft, day: { ...day, resinEmpty: !day.resinEmpty } })}>
                  <Drop weight="duotone" aria-hidden />{brief.resinButton}
                </button>
              )}
              {!sample && brief.hasPlans && (
                <Link to={planReviewPath}><CheckCircle weight="duotone" aria-hidden />Mark plan as done</Link>
              )}
              {sample && (
                <button type="button" onClick={() => setDraft(undefined)} disabled={!draft}>
                  <ArrowCounterClockwise aria-hidden /> Reset sample
                </button>
              )}
            </div>
          </div>
        </div>
        <footer>
          {sample ? <span id="preview-note">Sample tasks only. Nothing is saved or sent.</span> : <>
            <Link to={pagePaths.Inventory}><Backpack size={17} aria-hidden />Inventory</Link>
            <Link to={pagePaths.Dashboard}>Open Dashboard <ArrowRight size={16} aria-hidden /></Link>
          </>}
        </footer>
      </article>
      {!sample && (
        <div className="preview-note">
          <span id="preview-note">Task and Resin changes stay in this preview.</span>
          {draft && <button type="button" onClick={() => setDraft(undefined)}><ArrowCounterClockwise aria-hidden />Reset</button>}
        </div>
      )}
    </aside>
  );
}
