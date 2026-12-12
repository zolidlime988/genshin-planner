import { X } from "@phosphor-icons/react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { PresenceState } from "./motion";

type Props = {
  title: string;
  children: ReactNode;
  variant: "compact" | "standard" | "wide";
  state: PresenceState;
  onClose: () => void;
  locked?: boolean;
};

const controls = 'button, [href], input:not([type="hidden"]), select, textarea, [tabindex]';

export function Dialog({ title, children, variant, state, onClose, locked = false }: Props) {
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || state === "closing") return;
      if (event.key === "Escape" && !locked) { onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialog.current?.querySelectorAll<HTMLElement>(controls) ?? [])
        .filter((element) => element.tabIndex >= 0 && !element.matches(":disabled")
          && !element.closest('[hidden], [inert], [aria-hidden="true"]'));
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) { event.preventDefault(); dialog.current?.focus(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [locked, onClose, state]);

  return createPortal(
    <div className="modal-backdrop" data-dialog-root="" data-state={state}
      onMouseDown={(event) => { if (!locked && event.target === event.currentTarget) onClose(); }}>
      <section ref={dialog} className={`dialog dialog-${variant}`} data-state={state}
        tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} inert={state === "closing"}>
        <header>
          <h2 id={titleId}>{title}</h2>
          <button ref={close} aria-label="Close dialog" onClick={onClose} disabled={locked}><X /></button>
        </header>
        {children}
      </section>
      <div className="dialog-portal-layer" data-dialog-portal="" />
    </div>,
    document.body,
  );
}
