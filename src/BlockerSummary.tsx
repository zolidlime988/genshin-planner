import { CaretRight, Clock, DropSlash, Info, WarningCircle } from "@phosphor-icons/react";
import { useId, useState } from "react";

import { MaterialAssetImage, Portrait } from "./PresentationParts";
import { formatNumber, gradeName, planBlockers, type PendingBoss, type Shortage } from "./presentation";
import type { ApiInventoryItem, ApiQueueItem } from "./shared/api";
import { Collapsible } from "./ui/Collapsible";
import { Tooltip } from "./ui/Tooltip";
import "./blocker-summary.css";

function OutsideMaterials({ materials, missing }: {
  materials: Shortage[];
  missing: ApiQueueItem["estimate"]["allocationMissing"];
}) {
  return <div className="outside-materials">
    <span className="outside-label"><DropSlash weight="duotone" aria-hidden="true" />Outside Resin</span>
    <ul aria-label="Materials outside Resin">
      {materials.map(({ materialId, name, item, amount }) => {
        const grades = missing[materialId] ?? [];
        const quantity = formatNumber(amount);
        const breakdown = grades.length > 1 ? grades.flatMap((count, index) =>
          count > 0 ? [`${gradeName(item?.kind ?? "", index)} ×${formatNumber(count)}`] : [],
        ).reverse() : [];
        return <li key={materialId}>
          <Tooltip
            label={`${name}, ${quantity} needed`}
            heading={name}
            content={breakdown.length ? breakdown.join(" · ") : `${quantity} needed outside Resin`}
            triggerClassName="shortage"
          >
            <MaterialAssetImage src={item?.imageUrl ?? null} materialId={materialId} />
            <span className="shortage-name">{name}</span>
            <strong><span>×</span>{quantity}</strong>
          </Tooltip>
        </li>;
      })}
    </ul>
  </div>;
}

function BossStatus({ boss, missing }: { boss: PendingBoss; missing: readonly number[] | undefined }) {
  const amount = missing?.[0];
  return <Tooltip
    label={`${boss.status} for ${boss.name}`}
    heading={amount ? `${boss.name} ×${formatNumber(amount)}` : boss.name}
    content={`Schedule pending. ${boss.pricing}`}
    triggerClassName="pending-boss"
  >
    <Clock weight="duotone" aria-hidden="true" />{boss.status}<Info aria-hidden="true" />
  </Tooltip>;
}

function Notices({ name, messages }: { name: string; messages: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const [first, ...additional] = messages;
  const count = additional.length;
  return <div className="blocker-notices">
    <WarningCircle aria-hidden="true" weight="duotone" />
    <div>
      <p>{first}</p>
      {count > 0 && <Collapsible id={id} open={expanded}>
        {additional.map((message) => <p key={message}>{message}</p>)}
      </Collapsible>}
    </div>
    {count > 0 && <button type="button" className="more-blockers" onClick={() => setExpanded(!expanded)}
      aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      aria-label={`${expanded ? "Hide" : "Show"} ${count} more ${count === 1 ? "blocker" : "blockers"} for ${name}`}>
      {expanded ? "Less" : `+${count} more`}
      <CaretRight aria-hidden="true" className={`disclosure-caret${expanded ? " is-open" : ""}`} />
    </button>}
  </div>;
}

export function BlockerSummary({ plan, inventory, dashboard = false }: {
  plan: ApiQueueItem;
  inventory: readonly ApiInventoryItem[];
  dashboard?: boolean;
}) {
  const { blockers, allocationMissing } = plan.estimate;
  if (!blockers.length) return null;
  const { materials, bosses, messages } = planBlockers(plan, inventory);
  const needs = materials.length > 0 && <OutsideMaterials materials={materials} missing={allocationMissing} />;
  const reasons = <>
    {messages.length > 0 && <Notices name={plan.name} messages={messages} />}
    {bosses.map((boss) => <BossStatus key={boss.materialId} boss={boss} missing={allocationMissing[boss.materialId]} />)}
  </>;

  return <div className={dashboard ? "blocked-plan" : "plan-blockers"} role="group" aria-label={`Blockers for ${plan.name}`}>
    {dashboard ? <>
      <Portrait plan={plan} />
      <div className="blocker-identity"><h3>{plan.name}</h3>{reasons}</div>
      {needs}
    </> : <>
      {needs}
      {reasons}
    </>}
  </div>;
}
