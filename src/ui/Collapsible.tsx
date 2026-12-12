import type { ReactNode } from "react";

import { usePresence } from "./motion";

export function Collapsible({
  open,
  id,
  className = "",
  exitMs = 220,
  children,
}: {
  open: boolean;
  id?: string;
  className?: string;
  exitMs?: number;
  children: ReactNode;
}) {
  const { mounted, state } = usePresence(open, exitMs);
  if (!mounted) return null;

  return (
    <div
      id={id}
      className={`collapsible-track ${className}`.trim()}
      data-state={state}
      inert={state === "closing"}
      aria-hidden={state === "closing" ? true : undefined}
    >
      <div className="collapsible-inner">{children}</div>
    </div>
  );
}
