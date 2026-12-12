import { CheckCircle, Info, WarningCircle, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

import { usePresence } from "./motion";

export type NoticeContent = { message: string; tone: "success" | "error" | "info" };

const icons = { success: CheckCircle, error: WarningCircle, info: Info };

export function Notice({ content, onDismiss, onUndo, busy, inert }: {
  content: NoticeContent | null;
  onDismiss: () => void;
  onUndo: (() => void) | undefined;
  busy: boolean;
  inert: boolean;
}) {
  const [last, setLast] = useState(content);
  const { mounted, state } = usePresence(!!content);
  const [paused, setPaused] = useState(false);
  const timed = content?.tone === "success" && !onUndo;
  if (content && last !== content) setLast(content);
  if (!content && paused) setPaused(false);

  useEffect(() => {
    if (!timed || paused) return;
    const timer = window.setTimeout(onDismiss, 4500);
    return () => window.clearTimeout(timer);
  }, [content, timed, onDismiss, paused]);

  const visible = content ?? last;
  if (!mounted || !visible) return null;
  const Icon = icons[visible.tone];
  return (
    <div className="save-notice" data-tone={visible.tone} data-state={state} inert={!content || inert}
      onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <Icon aria-hidden="true" size={22} weight="duotone" />
      <span key={visible.message} role={visible.tone === "error" ? "alert" : "status"}>{visible.message}</span>
      {onUndo && <button className="text-button" disabled={busy} onClick={onUndo}>Undo</button>}
      <button className="text-button" aria-label="Dismiss notice" onClick={onDismiss}><X /></button>
    </div>
  );
}
