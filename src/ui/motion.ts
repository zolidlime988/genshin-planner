import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function supportsExitMotion(): boolean {
  return typeof window !== "undefined"
    && typeof Element !== "undefined"
    && typeof Element.prototype.getAnimations === "function"
    && !prefersReducedMotion();
}

export type PresenceState = "open" | "closing";

/**
 * Keeps an element mounted briefly during its CSS exit transition while
 * unmounting immediately under reduced motion or non-animated test runtimes.
 */
export function usePresence(open: boolean, exitMs = 170): Readonly<{
  mounted: boolean;
  state: PresenceState;
}> {
  const [rendered, setRendered] = useState(open);
  const [prevOpen, setPrevOpen] = useState(open);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setRendered(true);
    } else if (!supportsExitMotion()) {
      setRendered(false);
    }
  }

  useEffect(() => {
    if (open || !rendered) return;
    if (!supportsExitMotion()) {
      const immediate = window.setTimeout(() => setRendered(false), 0);
      return () => window.clearTimeout(immediate);
    }
    const timer = window.setTimeout(() => setRendered(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, rendered, exitMs]);

  return {
    mounted: open || rendered,
    state: open ? "open" : "closing",
  };
}

const motionEasing = (node: HTMLElement) => getComputedStyle(node).getPropertyValue("--ease-out").trim() || "ease-out";

type LayoutPosition = { x: number; y: number };

// Only observe direct children. Editing a nested input or updating a countdown
// must never remeasure the list, remount a row, or interrupt focus.
export function useListMotion<T extends HTMLElement>() {
  return useCallback((container: T | null) => {
    if (!container?.animate || typeof MutationObserver !== "function") return;
    const movement = new WeakMap<HTMLElement, Animation>();
    const measure = () => {
      const layout = new Map<HTMLElement, LayoutPosition>();
      if (prefersReducedMotion()) return layout;
      for (const row of container.children) {
        if (row instanceof HTMLElement) {
          layout.set(row, { x: row.offsetLeft, y: row.offsetTop });
        }
      }
      return layout;
    };
    let previous = measure();
    const changes = new MutationObserver(() => {
      const before = previous;
      previous = measure();
      if (!before.size || !previous.size) return;
      const easing = motionEasing(container);
      for (const [row, current] of previous) {
        const prior = before.get(row);
        if (!prior) continue;
        const dx = prior.x - current.x;
        const dy = prior.y - current.y;
        if (!dx && !dy) continue;
        movement.get(row)?.cancel();
        // A distant search result should not sweep across all the other rows.
        const start = Math.hypot(dx, dy) > 340
          ? { opacity: .4, translate: "0 6px" }
          : { translate: `${dx}px ${dy}px` };
        movement.set(row, row.animate([start, { translate: "0 0" }], { duration: 275, easing }));
      }
    });
    changes.observe(container, { childList: true });
    const resize = typeof ResizeObserver === "function"
      ? new ResizeObserver(() => { previous = measure(); })
      : null;
    resize?.observe(container);
    return () => {
      changes.disconnect();
      resize?.disconnect();
      for (const row of previous.keys()) movement.get(row)?.cancel();
    };
  }, []);
}

// Animate changing content (e.g. deferring runs) without animating viewport reflows.
// Observe the unconstrained inner element so the animation cannot trigger itself.
export function useHeightMotion() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = root.current;
    const content = container?.firstElementChild;
    if (!container || !content || typeof ResizeObserver !== "function" || !container.animate) return;
    let previous: DOMRectReadOnly | undefined;
    let animation: Animation | undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const before = previous;
      previous = entry.contentRect;
      if (!before) return;
      const startingHeight = animation?.playState === "running" ? container.offsetHeight : before.height;
      animation?.cancel();
      if (before.width !== previous.width || startingHeight === previous.height || prefersReducedMotion()) return;
      animation = container.animate([
        { height: startingHeight + "px", overflow: "clip" },
        { height: previous.height + "px", overflow: "clip" },
      ], {
        duration: 280,
        easing: motionEasing(container),
      });
    });
    observer.observe(content);
    return () => { observer.disconnect(); animation?.cancel(); };
  }, []);
  return root;
}
