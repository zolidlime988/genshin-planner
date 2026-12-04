import { useEffect, useState } from "react";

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
