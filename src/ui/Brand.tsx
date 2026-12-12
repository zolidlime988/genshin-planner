import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { isPlainClick, pagePaths, type Tab } from "../navigation";
import "./brand.css";

export function Brand({ onNavigate }: { onNavigate?: (page: Tab) => void }) {
  const identity = <>
    <img src="/assets/resin-runway-icon.svg?v=3#header" width="53" height="53" alt="" draggable={false} />
    <strong className="brand-name">Resin <span>Runway</span></strong>
  </>;

  if (!onNavigate) return <span className="brand">{identity}</span>;
  return <Link className="brand" to={pagePaths.Dashboard} aria-label="Resin Runway home"
    onClick={(event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      onNavigate("Dashboard");
    }}>
    {identity}
  </Link>;
}

export function BrandPanel({ heading, children }: { heading?: ReactNode; children: ReactNode }) {
  return <main className="entry-surface" aria-label="Resin Runway">
    <section className="entry-panel">
      {heading ? <><Brand /><h1>{heading}</h1></> : <h1 aria-label="Resin Runway"><Brand /></h1>}
      {children}
    </section>
  </main>;
}
