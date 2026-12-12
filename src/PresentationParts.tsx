import type { ApiInventoryItem, ApiQueueItem, PlanStatus } from "./shared/api";
import { planStatusLabels } from "./shared/activity";
import type { PlanControls } from "./PlanViews";
import { useId, useState, type ReactNode } from "react";
import { BookmarkSimple, CaretRight, CheckCircle, CircleHalf, Clock, Package, type Icon } from "@phosphor-icons/react";
import { formatNumber, humanizeBlocker } from "./presentation";
import { Collapsible } from "./ui/Collapsible";
import { materialLocalAssetUrl, toLocalAssetUrl } from "./shared/assets";
import { Skeleton } from "./ui/Loading";

export function CraftingBreakdown({ rows, tierOneNeeded }: {
  rows: readonly { grade: string; crafted: number; needed: number }[];
  tierOneNeeded?: number;
}) {
  return (
    <>
      <table className="craft-breakdown">
        <thead>
          <tr><th scope="col">Grade</th><th scope="col">Can craft</th><th scope="col">Still needed</th></tr>
        </thead>
        <tbody>
          {rows.map(({ grade, crafted, needed }) => (
            <tr key={grade}>
              <th scope="row">{grade}</th>
              <td className={crafted ? "craft-gain" : "craft-zero"}>{crafted ? `+${formatNumber(crafted)}` : "0"}</td>
              <td className={needed ? undefined : "craft-zero"}>{formatNumber(needed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="craft-summary">
        {tierOneNeeded === undefined ? "Uses surplus lower-tier materials." :
          tierOneNeeded === 0 ? "Fully covered after crafting" :
            <>Still needed in Tier 1 units <strong>≈ {formatNumber(tierOneNeeded)}</strong></>}
      </div>
    </>
  );
}

export function CharacterSplash({ artUrl, pending = false, lazy = false }: {
  artUrl: string | null | undefined;
  pending?: boolean;
  lazy?: boolean;
}) {
  const src = toLocalAssetUrl(artUrl);
  const [result, setResult] = useState<{ src: string; loaded: boolean } | null>(null);
  const resolved = result?.src === src;
  const loading = src ? !resolved : pending;
  return (
    <>
      {loading && <Skeleton tone="dark" className="splash-skeleton" radius={0} />}
      {src && (!resolved || result.loaded) && (
        <img
          key={src}
          className={`rr-media-img ${loading ? "is-loading" : "is-loaded"}`}
          src={src}
          alt=""
          loading={lazy ? "lazy" : "eager"}
          decoding="async"
          onLoad={() => setResult({ src, loaded: true })}
          onError={() => setResult({ src, loaded: false })}
        />
      )}
    </>
  );
}

export function MaterialAssetImage({ src, materialId }: { src: string | null; materialId: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const imageUrl = materialLocalAssetUrl(src, materialId);

  if (!imageUrl || failedUrl === imageUrl) {
    return (
      <span className="material-art material-art-placeholder" role="img" aria-label="Artwork unavailable">
        <Package aria-hidden="true" weight="light" />
      </span>
    );
  }
  const loaded = loadedUrl === imageUrl;
  return (
    <img
      key={imageUrl}
      className={`material-art rr-media-img${loaded ? " is-loaded" : ""}`}
      src={imageUrl}
      alt=""
      loading="lazy"
      decoding="async"
      onLoad={() => setLoadedUrl(imageUrl)}
      onError={() => setFailedUrl(imageUrl)}
    />
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        {eyebrow && <span>{eyebrow}</span>}
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  );
}

const states: Record<PlanStatus, { label: string; icon: Icon }> = {
  queued: { label: planStatusLabels["queued"], icon: Clock },
  "in-progress": { label: planStatusLabels["in-progress"], icon: CircleHalf },
  done: { label: planStatusLabels["done"], icon: CheckCircle },
  wishlist: { label: planStatusLabels["wishlist"], icon: BookmarkSimple },
};

export function Status({ status }: { status: PlanStatus }) {
  const { icon: Symbol, label } = states[status];
  return <span className={`plan-status ${status}`}><Symbol weight="bold" aria-hidden />{label}</span>;
}
export function Portrait({ plan }: { plan: ApiQueueItem }) {
  const fallback = "/assets/resin-runway-mark.webp";
  const src = toLocalAssetUrl(plan.imageUrl) || fallback;
  return <img className="plan-portrait" src={src} alt={`${plan.name} portrait`} onError={(event) => {
    if (event.currentTarget.getAttribute("src") !== fallback) event.currentTarget.src = fallback;
  }} />;
}
export function BlockerSummary({ plan, inventory, first, expanded, onToggle, children }: {
  plan: ApiQueueItem;
  inventory: readonly ApiInventoryItem[];
  first: string;
  expanded: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const id = useId();
  const additional = plan.estimate.blockers.filter((blocker) => blocker !== first);
  const count = additional.length;
  return <>
    <div className="blocker-copy">
      {children}
      <p>{humanizeBlocker(first, inventory)}</p>
      {count > 0 && <Collapsible id={id} open={expanded}>
        {additional.map((blocker) => <p key={blocker}>{humanizeBlocker(blocker, inventory)}</p>)}
      </Collapsible>}
    </div>
    {count > 0 && <button type="button" className="more-blockers" onClick={onToggle}
      aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      aria-label={`${expanded ? "Hide" : "Show"} ${count} more ${count === 1 ? "blocker" : "blockers"} for ${plan.name}`}>
      {expanded ? "Less" : `+${count} more`}
      <CaretRight aria-hidden="true" className={`disclosure-caret${expanded ? " is-open" : ""}`} />
    </button>}
  </>;
}

export function ClosePlanButton({ plan, controls }: { plan: ApiQueueItem; controls: PlanControls }) {
  return <button className="subtle-button close-plan" aria-label={`Mark ${plan.name} as done`} onClick={() => controls.review(plan)}>
    <CheckCircle weight="bold" /> Mark as done
  </button>;
}
