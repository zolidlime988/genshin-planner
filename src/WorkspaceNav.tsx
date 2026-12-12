import { useLayoutEffect, useRef, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import {
  Backpack, CalendarDots, CaretRight, Compass, GearSix, SquaresFour, Sword,
  User, UsersThree, X, type Icon,
} from "@phosphor-icons/react";

import { isPlainClick, pagePaths, type Tab } from "./navigation";
import type { BootstrapResponse } from "./shared/api";

const groups: readonly { label: string; links: readonly [Tab, Icon][] }[] = [
  { label: "Workspace", links: [
    ["Dashboard", SquaresFour], ["Characters", UsersThree], ["Planner", CalendarDots], ["Inventory", Backpack],
  ] },
  { label: "Reference", links: [["Domains", Compass], ["Bosses", Sword]] },
  { label: "Preferences", links: [["Settings", GearSix]] },
];

export function Brand() {
  return <div className="brand">
    <img src="/assets/resin-runway-icon.svg#header" width="40" height="40" alt="" />
    <strong>Resin Runway</strong>
  </div>;
}

export function WorkspaceNav({ tab, data, compact, open, collapsed, onClose, onNavigate }: {
  tab: Tab | undefined;
  data: BootstrapResponse;
  compact: boolean;
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onNavigate: (page: Tab) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const account = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    const list = nav.current;
    if (!list) return;
    const measure = () => {
      const active = list.querySelector("a.active");
      if (active instanceof HTMLElement) {
        list.style.setProperty("--active-y", active.offsetTop + "px");
        list.style.setProperty("--active-height", active.offsetHeight + "px");
      }
    };
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [tab]);

  useLayoutEffect(() => {
    if (open) close.current?.focus({ preventScroll: true });
  }, [open]);

  const visit = (event: MouseEvent, next: Tab) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    onNavigate(next);
  };
  return <>
    <div aria-hidden="true" className={`drawer-scrim${open ? " is-open" : ""}`} onClick={onClose} />
    <aside id="workspace-nav" className={`sidebar${open ? " is-open" : ""}`}
      inert={compact && !open} aria-hidden={compact && !open || undefined}
      role={open ? "dialog" : undefined} aria-modal={open || undefined} aria-label={open ? "Navigation" : undefined}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") onClose();
        if (event.key !== "Tab") return;
        if (event.shiftKey && event.target === close.current) {
          event.preventDefault();
          account.current?.focus();
        } else if (!event.shiftKey && event.target === account.current) {
          event.preventDefault();
          close.current?.focus();
        }
      }}>
      <div className="sidebar-head">
        <Brand />
        <button ref={close} className="drawer-close" aria-label="Close navigation" onClick={onClose}><X size={20} /></button>
      </div>
      <nav ref={nav} aria-label="Primary navigation">
        {groups.map(({ label, links }) => <div className="nav-group" key={label}>
          <span className="nav-caption" aria-hidden="true">{label}</span>
          {links.map(([page, Glyph]) => <Link key={page} to={pagePaths[page]}
            className={tab === page ? "active" : ""} aria-current={tab === page ? "page" : undefined}
            title={collapsed ? page : undefined} onClick={(event) => visit(event, page)}>
            <Glyph size={21} weight={tab === page ? "duotone" : "regular"} aria-hidden="true" />
            <span>{page}</span>
            {page === "Planner" && !!data.queue.length && <small aria-hidden="true">{data.queue.length}</small>}
          </Link>)}
        </div>)}
      </nav>
      <div className="sidebar-art" aria-hidden="true" />
      <Link ref={account} className="sidebar-account" to={pagePaths.Settings} aria-label="Account settings"
        title={collapsed ? "Account settings" : undefined} onClick={(event) => visit(event, "Settings")}>
        <span className="profile-icon"><User weight="duotone" size={22} /></span>
        <span className="account-copy"><strong>{data.user.displayName}</strong><small>Adventure Rank {data.settings.adventureRank}</small></span>
        <CaretRight size={15} />
      </Link>
    </aside>
  </>;
}
