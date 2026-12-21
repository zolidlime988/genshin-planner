import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { usePresence } from "./motion";
import "./tooltip.css";

type TooltipPlacement = "top" | "bottom";

type TooltipMetrics = Readonly<{
  style: CSSProperties;
  placement: TooltipPlacement;
}>;

const EDGE_PADDING = 12;
const GAP = 8;
const DEFAULT_WIDTH = 236;

function computeTooltipMetrics(trigger: HTMLElement, bubble: HTMLElement | null): TooltipMetrics {
  const rect = trigger.getBoundingClientRect();
  const viewportWidth = window.innerWidth || 1280;
  const viewportHeight = window.innerHeight || 800;
  const measuredWidth = bubble?.offsetWidth || DEFAULT_WIDTH;
  const measuredHeight = bubble?.offsetHeight || 72;
  const width = Math.min(measuredWidth, viewportWidth - EDGE_PADDING * 2);

  const spaceAbove = rect.top - EDGE_PADDING - GAP;
  const spaceBelow = viewportHeight - rect.bottom - EDGE_PADDING - GAP;
  const placement: TooltipPlacement = spaceAbove >= measuredHeight || spaceAbove >= spaceBelow ? "top" : "bottom";

  const triggerCenterX = rect.left + rect.width / 2;
  const clampedLeft = Math.max(
    EDGE_PADDING,
    Math.min(triggerCenterX - width / 2, viewportWidth - width - EDGE_PADDING),
  );
  const arrowOffset = Math.max(12, Math.min(triggerCenterX - clampedLeft, width - 12));

  const style: CSSProperties & { "--tooltip-arrow-x"?: string } = {
    position: "fixed",
    left: `${Math.round(clampedLeft)}px`,
    "--tooltip-arrow-x": `${Math.round(arrowOffset)}px`,
  };

  if (placement === "top") {
    style.bottom = `${Math.round(viewportHeight - rect.top + GAP)}px`;
  } else {
    style.top = `${Math.round(rect.bottom + GAP)}px`;
  }

  return { style, placement };
}

export type TooltipProps = Readonly<{
  label: string;
  heading?: string;
  content: ReactNode;
  children: ReactNode;
  triggerClassName?: string;
}>;

export function Tooltip({
  label,
  heading,
  content,
  children,
  triggerClassName,
}: TooltipProps) {
  const tooltipId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const activated = useRef(false);
  const [open, setOpen] = useState(false);
  const [metrics, setMetrics] = useState<TooltipMetrics | null>(null);
  const presence = usePresence(open, 120);

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openNow = useCallback(() => {
    cancelClose();
    setOpen(true);
  }, [cancelClose]);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      activated.current = false;
      setOpen(false);
    }, 110);
  }, [cancelClose]);

  const closeImmediately = useCallback(() => {
    cancelClose();
    activated.current = false;
    setOpen(false);
  }, [cancelClose]);

  useEffect(() => () => cancelClose(), [cancelClose]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    setMetrics(computeTooltipMetrics(triggerRef.current, bubbleRef.current));
  }, []);

  useLayoutEffect(() => {
    if (!presence.mounted) return;
    updatePosition();
  }, [presence.mounted, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Dismiss the tooltip before its parent dialog handles Escape.
      event.preventDefault();
      closeImmediately();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (triggerRef.current?.contains(target) || bubbleRef.current?.contains(target)) return;
      closeImmediately();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, closeImmediately, updatePosition]);

  const bubble = presence.mounted && typeof document !== "undefined"
    ? createPortal(
      <div
        ref={bubbleRef}
        id={tooltipId}
        role="tooltip"
        className="ui-tooltip"
        data-placement={metrics?.placement ?? "top"}
        data-state={presence.state}
        style={metrics?.style ?? { position: "fixed", visibility: "hidden" }}
        onMouseEnter={openNow}
        onMouseLeave={scheduleClose}
      >
        {heading && <strong className="ui-tooltip-heading">{heading}</strong>}
        <div className="ui-tooltip-body">{content}</div>
      </div>,
      document.body,
    )
    : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`ui-tooltip-trigger${triggerClassName ? ` ${triggerClassName}` : ""}`}
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onMouseEnter={openNow}
        onMouseLeave={scheduleClose}
        onFocus={openNow}
        onBlur={closeImmediately}
        onClick={(event) => {
          event.stopPropagation();
          // A tap can fire hover and focus before click. Only a second activation dismisses it.
          if (activated.current) closeImmediately();
          else {
            activated.current = true;
            openNow();
          }
        }}
      >
        {children}
      </button>
      {bubble}
    </>
  );
}
