import { CircleNotch } from "@phosphor-icons/react";
import type { CSSProperties } from "react";

import "./loading.css";

export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return <CircleNotch size={size} weight="bold" aria-hidden="true" className={`rr-spinner ${className}`.trim()} />;
}

export function Skeleton({
  width,
  height,
  radius,
  tone = "paper",
  className = "",
}: {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  tone?: "paper" | "dark";
  className?: string;
}) {
  const style: CSSProperties = {};
  if (width !== undefined) style.width = typeof width === "number" ? `${width}px` : width;
  if (height !== undefined) style.height = typeof height === "number" ? `${height}px` : height;
  if (radius !== undefined) style.borderRadius = typeof radius === "number" ? `${radius}px` : radius;
  return <span aria-hidden="true" className={`rr-sk rr-sk-${tone} ${className}`.trim()} style={style} />;
}

export function AppShellSkeleton() {
  return (
    <main className="app-shell rr-shell-skeleton" aria-label="Resin Runway" aria-busy="true">
      <header className="topbar">
        <div className="brand">
          <img src="/assets/resin-runway-icon.svg#header" width="55" height="55" alt="" />
          <strong>Resin Runway</strong>
        </div>
        <div className="top-meta rr-topbar-sk">
          <Skeleton width={142} height={16} radius={999} tone="dark" />
          <i />
          <Skeleton width={116} height={24} radius={999} tone="dark" />
        </div>
      </header>
      <aside className="sidebar" aria-hidden="true">
        <div className="rr-nav-sk">
          {Array.from({ length: 7 }, (_, index) => (
            <div key={index} className="rr-nav-sk-item">
              <Skeleton width={20} height={20} radius={6} tone="dark" />
              <Skeleton width={index % 2 === 0 ? "62%" : "48%"} height={15} radius={6} tone="dark" />
            </div>
          ))}
        </div>
        <img className="sidebar-compass" src="/assets/resin-runway-mark.webp" alt="" />
      </aside>
      <section className="content" aria-label="Loading workspace">
        <div className="view-transition">
          <div className="rr-sr-status" role="status" aria-live="polite">
            <Spinner size={16} />
            <span>Loading your runway — checking your plans and captured rates.</span>
          </div>
          <div className="workspace-view today-page" aria-hidden="true">
            <div className="page-header">
              <div className="rr-stack-sm">
                <Skeleton width={92} height={13} radius={4} />
                <Skeleton width={230} height={30} radius={7} />
              </div>
              <Skeleton width={168} height={42} radius={7} />
            </div>
            <div className="today-layout">
              <div className="today-work">
                <section className="paper today-checklist">
                  <div className="daily-summary">
                    <div>
                      <Skeleton width={120} height={15} radius={5} tone="dark" />
                      <Skeleton width={88} height={34} radius={7} tone="dark" />
                      <Skeleton width="100%" height={6} radius={999} tone="dark" />
                    </div>
                    <div>
                      <Skeleton width={132} height={15} radius={5} tone="dark" />
                      <Skeleton width={104} height={34} radius={7} tone="dark" />
                      <Skeleton width="100%" height={6} radius={999} tone="dark" />
                    </div>
                  </div>
                  <div className="day-line">
                    <Skeleton width={175} height={14} radius={4} />
                    <Skeleton width={160} height={14} radius={4} />
                  </div>
                  {Array.from({ length: 2 }, (_, groupIndex) => (
                    <div key={groupIndex} className="task-group rr-sk-task-group">
                      <div className="task-identity">
                        <Skeleton width={42} height={42} radius={9} />
                        <Skeleton width={120} height={19} radius={5} />
                        <Skeleton width={76} height={24} radius={5} className="rr-ml-auto" />
                      </div>
                      {Array.from({ length: 2 }, (_, taskIndex) => (
                        <div key={taskIndex} className="rr-sk-task-row">
                          <Skeleton width={20} height={20} radius={4} />
                          <Skeleton width={40} height={40} radius={7} />
                          <div className="rr-stack-xs">
                            <Skeleton width="55%" height={14} radius={4} />
                            <Skeleton width="38%" height={11} radius={4} />
                          </div>
                          <div className="rr-stack-xs rr-align-end">
                            <Skeleton width={48} height={14} radius={4} />
                            <Skeleton width={62} height={11} radius={4} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
              </div>
              <aside className="today-rail">
                <section className="paper overview rr-stack-md">
                  <Skeleton width={138} height={22} radius={6} />
                  {Array.from({ length: 4 }, (_, index) => (
                    <div key={index} className="rr-sk-overview-row">
                      <Skeleton width={92} height={24} radius={5} />
                      <Skeleton width={24} height={18} radius={4} />
                    </div>
                  ))}
                </section>
                <section className="paper runway-estimate rr-stack-md">
                  <Skeleton width={186} height={22} radius={6} />
                  <Skeleton width={128} height={36} radius={7} />
                  <Skeleton width="84%" height={14} radius={4} />
                  <Skeleton width="66%" height={14} radius={4} />
                </section>
              </aside>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

export function CharacterGridSkeleton({ count = 10, withToolbar = false }: { count?: number; withToolbar?: boolean }) {
  return (
    <div className="rr-sk-region" aria-hidden="true">
      {withToolbar && (
        <div className="collection-toolbar rr-sk-toolbar">
          <div className="collection-controls">
            <Skeleton width="100%" height={40} radius={7} />
            <Skeleton width={170} height={40} radius={7} />
            <Skeleton width={96} height={40} radius={7} />
          </div>
          <Skeleton width={130} height={14} radius={4} />
        </div>
      )}
      <div className="portrait-grid">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="paper catalog-portrait rr-sk-portrait-card">
            <div className="rr-sk-portrait-banner">
              <Skeleton width="100%" height="100%" radius={0} tone="dark" />
            </div>
            <Skeleton width="68%" height={18} radius={5} className="rr-sk-portrait-title" />
            <Skeleton width="54%" height={20} radius={5} />
            <div className="catalog-plan-action">
              <Skeleton width={108} height={34} radius={7} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PlanRowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="plan-rows rr-sk-batch" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="paper plan-row rr-sk-plan-row">
          <div className="plan-lead">
            <Skeleton width={70} height={70} radius={10} />
            <div className="rr-stack-xs rr-flex-1">
              <Skeleton width={160} height={22} radius={5} />
              <div className="rr-inline-sk">
                <Skeleton width={82} height={22} radius={5} />
                <Skeleton width={96} height={22} radius={5} />
              </div>
              <Skeleton width={210} height={12} radius={4} />
            </div>
            <div className="rr-stack-xs rr-align-end">
              <Skeleton width={108} height={22} radius={5} />
              <Skeleton width={128} height={13} radius={4} />
            </div>
          </div>
          <div className="plan-actions">
            <Skeleton width={76} height={26} radius={6} />
            <Skeleton width={150} height={14} radius={4} />
            <div className="row-buttons">
              <Skeleton width={86} height={34} radius={7} />
              <Skeleton width={112} height={34} radius={7} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function InventoryGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="inventory-grid rr-sk-batch" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <article key={index} className="rr-sk-inventory-card">
          <Skeleton width={56} height={56} radius={7} />
          <div className="rr-stack-xs">
            <Skeleton width="76%" height={17} radius={5} />
            <Skeleton width="48%" height={11} radius={4} />
          </div>
          <Skeleton width={128} height={38} radius={5} />
          <div className="need rr-stack-xs">
            <Skeleton width={64} height={11} radius={4} />
            <Skeleton width={74} height={21} radius={5} />
          </div>
        </article>
      ))}
    </div>
  );
}

export function RateTableRowsSkeleton({ count = 4, columns = 6 }: { count?: number; columns?: number }) {
  return (
    <div className="rr-sk-table-rows" aria-hidden="true">
      {Array.from({ length: count }, (_, rowIndex) => (
        <div key={rowIndex} className="rr-sk-table-row" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {Array.from({ length: columns }, (_, colIndex) => (
            <Skeleton key={colIndex} width={colIndex === 4 ? "86%" : "62%"} height={15} radius={4} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CatalogModalSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="catalog-list rr-sk-batch" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="rr-sk-catalog-option">
          <Skeleton width={46} height={46} radius={5} />
          <div className="rr-stack-xs rr-flex-1">
            <Skeleton width="66%" height={15} radius={4} />
            <Skeleton width="48%" height={11} radius={4} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EnkaPreviewSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="enka-preview rr-sk-enka" aria-hidden="true">
      <Skeleton width={160} height={16} radius={4} />
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="rr-sk-enka-row">
          <Skeleton width={18} height={18} radius={4} />
          <div className="rr-stack-xs rr-flex-1">
            <Skeleton width="46%" height={14} radius={4} />
            <Skeleton width="72%" height={11} radius={4} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SyncHistorySkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="rr-sk-sync-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="rr-sk-sync-row">
          <div className="rr-stack-xs">
            <Skeleton width={128} height={14} radius={4} />
            <Skeleton width={56} height={11} radius={4} />
          </div>
          <Skeleton width={72} height={14} radius={4} />
          <Skeleton width={74} height={22} radius={5} />
          <div className="rr-stack-xs">
            <Skeleton width={132} height={14} radius={4} />
            <Skeleton width={168} height={11} radius={4} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MaterialGuideSkeleton() {
  return (
    <div className="mg-skeleton" role="status" aria-live="polite">
      <div className="mg-skeleton-status">
        <Spinner size={16} />
        <span>Loading material guide…</span>
      </div>
      <div className="mg-groups" aria-hidden="true">
        {[6, 6].map((tileCount, sectionIndex) => (
          <section key={sectionIndex} className="mg-group">
            <header className="mg-sk-group-head">
              <Skeleton width={20} height={20} radius={5} tone="dark" />
              <Skeleton width={sectionIndex === 0 ? 116 : 92} height={22} radius={5} tone="dark" />
              <Skeleton width={118} height={12} radius={4} tone="dark" />
            </header>
            <ul>
              {Array.from({ length: tileCount }, (_, tileIndex) => (
                <li key={tileIndex} className="mg-item">
                  <Skeleton width={62} height={62} radius={8} tone="dark" />
                  <Skeleton width={36} height={18} radius={4} tone="dark" className="mg-sk-amount" />
                  <Skeleton width="82%" height={11} radius={4} tone="dark" />
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section className="mg-group mg-common">
          <header className="mg-sk-group-head">
            <Skeleton width={20} height={20} radius={5} tone="dark" />
            <Skeleton width={118} height={22} radius={5} tone="dark" />
            <Skeleton width={110} height={12} radius={4} tone="dark" />
          </header>
          <ul>
            {Array.from({ length: 3 }, (_, tileIndex) => (
              <li key={tileIndex} className="mg-item">
                <Skeleton width={62} height={62} radius={8} tone="dark" />
                <Skeleton width={56} height={18} radius={4} tone="dark" className="mg-sk-amount" />
                <Skeleton width="76%" height={11} radius={4} tone="dark" />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
