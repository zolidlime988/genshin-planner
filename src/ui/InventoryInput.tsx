import { Check, Minus, Plus } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { ApiInventoryItem } from "../shared/api";
import { materialName } from "../presentation";
import { formatAmountInput, formatCompactAmount, formatEditableDigits, parseAmountInput } from "./amount-format";
import { Spinner } from "./Loading";
import "./inventory-input.css";

const LARGE_UNIT_KINDS = new Set(["currency", "experience", "weapon-xp"]);

const tierMetadata: Readonly<Record<string, ReadonlyArray<{ label: string; title: string; rarity: 1 | 2 | 3 | 4 | 5 }>>> = {
  gem: [
    { label: "Tier 1", title: "Sliver", rarity: 2 },
    { label: "Tier 2", title: "Fragment", rarity: 3 },
    { label: "Tier 3", title: "Chunk", rarity: 4 },
    { label: "Tier 4", title: "Gemstone", rarity: 5 },
  ],
  "talent-book": [
    { label: "Tier 1", title: "Teachings", rarity: 2 },
    { label: "Tier 2", title: "Guide", rarity: 3 },
    { label: "Tier 3", title: "Philosophies", rarity: 4 },
  ],
  "weapon-domain": [
    { label: "Tier 1", title: "Tier 1 (2-star)", rarity: 2 },
    { label: "Tier 2", title: "Tier 2 (3-star)", rarity: 3 },
    { label: "Tier 3", title: "Tier 3 (4-star)", rarity: 4 },
    { label: "Tier 4", title: "Tier 4 (5-star)", rarity: 5 },
  ],
  "weapon-ascension": [
    { label: "Tier 1", title: "Tier 1 (2-star)", rarity: 2 },
    { label: "Tier 2", title: "Tier 2 (3-star)", rarity: 3 },
    { label: "Tier 3", title: "Tier 3 (4-star)", rarity: 4 },
    { label: "Tier 4", title: "Tier 4 (5-star)", rarity: 5 },
  ],
  "enemy-drop": [
    { label: "Tier 1", title: "Tier 1 (1-star)", rarity: 1 },
    { label: "Tier 2", title: "Tier 2 (2-star)", rarity: 2 },
    { label: "Tier 3", title: "Tier 3 (3-star)", rarity: 3 },
  ],
};

export function InventoryAmounts({
  item,
  onSave,
}: {
  item: ApiInventoryItem;
  onSave: (amounts: readonly number[]) => Promise<boolean>;
}) {
  const tierCount = Math.max(1, item.owned.length, item.needed.length);
  const initialAmounts = Array.from({ length: tierCount }, (_, index) => item.owned[index] ?? 0);
  const isLargeUnit = LARGE_UNIT_KINDS.has(item.kind);
  const showStepper = tierCount === 1 && !isLargeUnit;

  const [texts, setTexts] = useState<readonly string[]>(() => initialAmounts.map(formatAmountInput));
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [committedAmounts, setCommittedAmounts] = useState<readonly number[]>(initialAmounts);
  const [prevServerOwnedKey, setPrevServerOwnedKey] = useState(initialAmounts.join(","));
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const savedTimerRef = useRef<number | null>(null);
  const stepTimerRef = useRef<number | null>(null);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const serverOwnedKey = initialAmounts.join(",");

  if (serverOwnedKey !== prevServerOwnedKey) {
    setPrevServerOwnedKey(serverOwnedKey);
    const isEditingInside = focusedIndex !== null;
    setTexts((current) => initialAmounts.map((serverVal, idx) => {
      const currentText = current[idx];
      const currentParsed = currentText === undefined ? serverVal : parseAmountInput(currentText);
      const wasDirty = currentParsed !== (committedAmounts[idx] ?? 0);
      if (idx === focusedIndex || (isEditingInside && wasDirty)) {
        return currentText ?? formatAmountInput(serverVal);
      }
      return formatAmountInput(serverVal);
    }));
    if (!isEditingInside) {
      setCommittedAmounts(initialAmounts);
    }
  }

  useEffect(() => () => {
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    if (stepTimerRef.current !== null) window.clearTimeout(stepTimerRef.current);
  }, []);

  const commit = async (amounts: readonly number[]) => {
    const unchanged = amounts.length === committedAmounts.length
      && amounts.every((value, idx) => value === committedAmounts[idx]);
    if (unchanged) return;
    setCommittedAmounts(amounts);
    setSaveState("saving");
    const ok = await onSave(amounts);
    if (ok) {
      setSaveState("saved");
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setSaveState("idle"), 1500);
    } else {
      setSaveState("idle");
    }
  };

  const handleChange = (index: number, raw: string, selectionStart: number | null) => {
    const digitsBeforeCaret = selectionStart !== null
      ? raw.slice(0, selectionStart).replace(/[^\d]/g, "").length
      : null;
    const formatted = formatEditableDigits(raw);
    setTexts((current) => current.map((entry, idx) => (idx === index ? formatted : entry)));

    if (digitsBeforeCaret !== null && !/[km.]/i.test(formatted)) {
      const target = inputRefs.current[index];
      if (target) {
        let seenDigits = 0;
        let nextCaret = formatted.length;
        for (let i = 0; i < formatted.length; i += 1) {
          if (seenDigits === digitsBeforeCaret) {
            nextCaret = i;
            break;
          }
          if (/\d/.test(formatted[i]!)) seenDigits += 1;
        }
        window.requestAnimationFrame(() => {
          if (document.activeElement === target) {
            target.setSelectionRange(nextCaret, nextCaret);
          }
        });
      }
    }
  };

  const commitFromTexts = (sourceTexts: readonly string[]) => {
    const parsed = sourceTexts.map(parseAmountInput);
    setTexts(parsed.map(formatAmountInput));
    void commit(parsed);
  };

  const stepAmount = (index: number, delta: number, immediateCommit = false) => {
    const currentParsed = texts.map(parseAmountInput);
    const nextValue = Math.max(0, (currentParsed[index] ?? 0) + delta);
    const nextAmounts = currentParsed.map((entry, idx) => (idx === index ? nextValue : entry));
    setTexts(nextAmounts.map(formatAmountInput));
    if (stepTimerRef.current !== null) window.clearTimeout(stepTimerRef.current);
    if (immediateCommit) {
      void commit(nextAmounts);
    } else {
      stepTimerRef.current = window.setTimeout(() => {
        stepTimerRef.current = null;
        void commit(nextAmounts);
      }, 280);
    }
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitFromTexts(texts);
      event.currentTarget.blur();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setTexts(committedAmounts.map(formatAmountInput));
      event.currentTarget.blur();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      stepAmount(index, event.shiftKey ? 10 : 1, false);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      stepAmount(index, event.shiftKey ? -10 : -1, false);
    }
  };

  const tiers = tierMetadata[item.kind];
  const displayName = materialName(item);

  return (
    <div
      className={`inventory-levels${tierCount === 1 ? " is-single" : ""}${isLargeUnit ? " is-large-unit" : ""}`}
    >
      {texts.map((text, index) => {
        const numericValue = parseAmountInput(text);
        const compactHint = isLargeUnit ? formatCompactAmount(numericValue) : null;
        const tierInfo = tierCount > 1 ? tiers?.[index] : undefined;
        const labelText = tierCount === 1 ? "Owned" : (tierInfo?.label ?? `Tier ${index + 1}`);
        const ariaLabel = tierCount === 1 ? `${displayName} owned` : `${displayName} tier ${index + 1} owned`;

        return (
          <label key={index} className="inv-field" title={tierInfo?.title}>
            <span className="inventory-tier-head">
              <span className="inv-tier-label">
                {tierInfo && <i className={`inv-rarity-dot grade-${tierInfo.rarity}`} aria-hidden="true" />}
                <span>{labelText}</span>
              </span>
              {index === 0 && saveState === "saving" && (
                <span className="rr-inline-save-state">
                  <Spinner size={11} />
                  Saving
                </span>
              )}
              {index === 0 && saveState === "saved" && (
                <span className="rr-inline-save-state is-saved">
                  <Check size={11} weight="bold" />
                  Saved
                </span>
              )}
            </span>
            <div className={`inv-input-shell${showStepper ? " has-stepper" : ""}${compactHint ? " has-hint" : ""}`}>
              {showStepper && (
                <button
                  type="button"
                  className="inv-step-btn"
                  aria-label={`Decrease ${displayName} owned`}
                  disabled={numericValue <= 0}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => stepAmount(index, -1)}
                >
                  <Minus size={12} weight="bold" aria-hidden="true" />
                </button>
              )}
              <input
                ref={(node) => { inputRefs.current[index] = node; }}
                aria-label={ariaLabel}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                title={isLargeUnit ? "Type a number or shorthand like 18m or 250k" : undefined}
                value={text}
                onFocus={(event) => {
                  setFocusedIndex(index);
                  event.currentTarget.select();
                }}
                onChange={(event) => handleChange(index, event.currentTarget.value, event.currentTarget.selectionStart)}
                onKeyDown={(event) => handleKeyDown(index, event)}
                onBlur={() => {
                  setFocusedIndex((current) => (current === index ? null : current));
                  commitFromTexts(texts);
                }}
              />
              {compactHint && (
                <span className="inv-compact-badge" aria-hidden="true">
                  {compactHint}
                </span>
              )}
              {showStepper && (
                <button
                  type="button"
                  className="inv-step-btn"
                  aria-label={`Increase ${displayName} owned`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => stepAmount(index, 1)}
                >
                  <Plus size={12} weight="bold" aria-hidden="true" />
                </button>
              )}
            </div>
          </label>
        );
      })}
    </div>
  );
}
