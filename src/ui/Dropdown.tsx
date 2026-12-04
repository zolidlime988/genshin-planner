import { CaretDown, Check, MagnifyingGlass, X } from "@phosphor-icons/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { Spinner } from "./Loading";
import { usePresence } from "./motion";
import "./dropdown.css";

export type DropdownOption = Readonly<{
  value: string;
  label: string;
  description?: string;
  badge?: string;
  group?: string;
  disabled?: boolean;
  keywords?: string;
  ariaLabel?: string;
}>;

export type DropdownProps = Readonly<{
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: ReadonlyArray<DropdownOption>;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  menuAriaLabel?: string;
  placeholder?: string;
  variant?: "default" | "compact" | "topbar";
  align?: "start" | "end";
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  renderTriggerContent?: (selected: DropdownOption | undefined) => ReactNode;
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
  menuMinWidth?: number;
}>;

type MenuPlacement = "bottom" | "top";

type MenuMetrics = Readonly<{
  style: CSSProperties;
  placement: MenuPlacement;
}>;

const normalizeText = (value: string): string => value.trim().toLocaleLowerCase("en");

function computeMenuMetrics(
  trigger: HTMLElement,
  align: "start" | "end",
  menuMinWidth?: number,
): MenuMetrics {
  const rect = trigger.getBoundingClientRect();
  const viewportWidth = window.innerWidth || 1280;
  const viewportHeight = window.innerHeight || 800;
  const edgePadding = 12;
  const gap = 6;
  const spaceBelow = viewportHeight - rect.bottom - edgePadding - gap;
  const spaceAbove = rect.top - edgePadding - gap;
  const placement: MenuPlacement = spaceBelow < 210 && spaceAbove > spaceBelow ? "top" : "bottom";
  const availableHeight = placement === "bottom" ? spaceBelow : spaceAbove;
  const maxHeight = Math.max(150, Math.min(340, availableHeight));
  const minWidth = Math.min(viewportWidth - edgePadding * 2, Math.max(rect.width, menuMinWidth ?? 0));
  const maxWidth = Math.min(viewportWidth - edgePadding * 2, Math.max(minWidth, 420));

  const style: CSSProperties = {
    position: "fixed",
    minWidth: `${Math.round(minWidth)}px`,
    maxWidth: `${Math.round(maxWidth)}px`,
    maxHeight: `${Math.round(maxHeight)}px`,
  };

  if (placement === "bottom") {
    style.top = `${Math.round(rect.bottom + gap)}px`;
  } else {
    style.bottom = `${Math.round(viewportHeight - rect.top + gap)}px`;
  }

  if (align === "end") {
    const desiredRight = Math.max(edgePadding, viewportWidth - rect.right);
    const maxRight = Math.max(edgePadding, viewportWidth - minWidth - edgePadding);
    style.right = `${Math.round(Math.min(desiredRight, maxRight))}px`;
  } else {
    const maxLeft = Math.max(edgePadding, viewportWidth - minWidth - edgePadding);
    style.left = `${Math.round(Math.max(edgePadding, Math.min(rect.left, maxLeft)))}px`;
  }

  return { style, placement };
}

export function Dropdown({
  id,
  name,
  value,
  defaultValue,
  onChange,
  options,
  ariaLabel,
  ariaLabelledBy,
  menuAriaLabel,
  placeholder = "Select an option",
  variant = "default",
  align = "start",
  searchable = false,
  searchPlaceholder = "Search options…",
  disabled = false,
  loading = false,
  loadingLabel = "Loading…",
  renderTriggerContent,
  className = "",
  triggerClassName = "",
  menuClassName = "",
  menuMinWidth,
}: DropdownProps) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const listboxId = `${triggerId}-listbox`;
  const [internalValue, setInternalValue] = useState<string>(() => value ?? defaultValue ?? options[0]?.value ?? "");
  const currentValue = value !== undefined ? value : internalValue;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [metrics, setMetrics] = useState<MenuMetrics | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({ buffer: "", timer: null });

  const { mounted, state: presenceState } = usePresence(open, 160);
  const isDisabled = disabled || loading;

  const selectedOption = useMemo(
    () => options.find((option) => option.value === currentValue),
    [options, currentValue],
  );

  const filteredOptions = useMemo(() => {
    if (!searchable) return options;
    const term = normalizeText(query);
    if (!term) return options;
    return options.filter((option) => {
      const haystack = normalizeText(
        [option.label, option.description, option.badge, option.group, option.keywords].filter(Boolean).join(" "),
      );
      return haystack.includes(term);
    });
  }, [options, query, searchable]);

  const enabledIndices = useMemo(
    () => filteredOptions.map((option, index) => (option.disabled ? -1 : index)).filter((index) => index >= 0),
    [filteredOptions],
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    setMetrics(computeMenuMetrics(trigger, align, menuMinWidth));
  }, [align, menuMinWidth]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setQuery("");
    if (restoreFocus) {
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, []);

  const openMenu = useCallback((initialDirection?: "first" | "last") => {
    if (isDisabled) return;
    const host = triggerRef.current?.closest("[data-dialog-root]")?.querySelector<HTMLElement>("[data-dialog-portal]")
      ?? document.body;
    setPortalHost(host);
    if (triggerRef.current) {
      setMetrics(computeMenuMetrics(triggerRef.current, align, menuMinWidth));
    }
    setQuery("");
    const selectedIndex = options.findIndex((option) => option.value === currentValue && !option.disabled);
    const firstEnabled = options.findIndex((option) => !option.disabled);
    let lastEnabled = -1;
    for (let index = options.length - 1; index >= 0; index -= 1) {
      if (!options[index]?.disabled) {
        lastEnabled = index;
        break;
      }
    }
    if (initialDirection === "first") setActiveIndex(firstEnabled);
    else if (initialDirection === "last") setActiveIndex(lastEnabled);
    else setActiveIndex(selectedIndex >= 0 ? selectedIndex : firstEnabled);
    setOpen(true);
  }, [align, currentValue, isDisabled, menuMinWidth, options]);

  const commitValue = useCallback((option: DropdownOption) => {
    if (option.disabled) return;
    if (value === undefined) setInternalValue(option.value);
    onChange?.(option.value);
    closeMenu(true);
  }, [closeMenu, onChange, value]);

  const resolvedActiveIndex = useMemo(() => {
    if (!open || filteredOptions.length === 0) return -1;
    if (activeIndex >= 0 && activeIndex < filteredOptions.length && !filteredOptions[activeIndex]?.disabled) {
      return activeIndex;
    }
    const selected = filteredOptions.findIndex((option) => option.value === currentValue && !option.disabled);
    return selected >= 0 ? selected : (enabledIndices[0] ?? -1);
  }, [open, filteredOptions, activeIndex, currentValue, enabledIndices]);

  // Focus search input when opening a searchable dropdown
  useEffect(() => {
    if (!open || !searchable) return;
    const frame = window.requestAnimationFrame(() => {
      searchRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, searchable]);

  // Scroll active option into view inside listbox
  useLayoutEffect(() => {
    if (!open || resolvedActiveIndex < 0 || !listRef.current) return;
    const optionElement = listRef.current.querySelector<HTMLElement>(`[data-option-index="${resolvedActiveIndex}"]`);
    if (optionElement && typeof optionElement.scrollIntoView === "function") {
      optionElement.scrollIntoView({ block: "nearest" });
    }
  }, [open, resolvedActiveIndex]);

  // Outside click, Escape key, resize & ancestor scroll tracking
  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      closeMenu(true);
    };

    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        closeMenu(false);
        return;
      }
      updatePosition();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", handleScroll, true);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open, closeMenu, updatePosition]);

  useEffect(() => () => {
    if (typeaheadRef.current.timer !== null) {
      window.clearTimeout(typeaheadRef.current.timer);
    }
  }, []);

  const moveHighlight = (step: 1 | -1 | "first" | "last") => {
    if (enabledIndices.length === 0) return;
    if (step === "first") {
      setActiveIndex(enabledIndices[0]!);
      return;
    }
    if (step === "last") {
      setActiveIndex(enabledIndices.at(-1)!);
      return;
    }
    const position = enabledIndices.indexOf(resolvedActiveIndex);
    if (position === -1) {
      setActiveIndex(step === 1 ? enabledIndices[0]! : enabledIndices.at(-1)!);
      return;
    }
    const nextPosition = (position + step + enabledIndices.length) % enabledIndices.length;
    setActiveIndex(enabledIndices[nextPosition]!);
  };

  const handleTypeahead = (character: string) => {
    const state = typeaheadRef.current;
    state.buffer += character.toLocaleLowerCase("en");
    if (state.timer !== null) window.clearTimeout(state.timer);
    state.timer = window.setTimeout(() => {
      state.buffer = "";
      state.timer = null;
    }, 600);

    const startsWith = filteredOptions.findIndex(
      (option) => !option.disabled && normalizeText(option.label).startsWith(state.buffer),
    );
    const match = startsWith >= 0
      ? startsWith
      : filteredOptions.findIndex(
        (option) => !option.disabled && normalizeText(`${option.label} ${option.keywords ?? ""}`).includes(state.buffer),
      );

    if (match >= 0) {
      setActiveIndex(match);
    }
  };

  const handleNavigationKey = (event: ReactKeyboardEvent<HTMLElement>, fromSearch = false) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) openMenu("first");
      else moveHighlight(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) openMenu("last");
      else moveHighlight(-1);
      return;
    }
    if (event.key === "Home" && open && !fromSearch) {
      event.preventDefault();
      moveHighlight("first");
      return;
    }
    if (event.key === "End" && open && !fromSearch) {
      event.preventDefault();
      moveHighlight("last");
      return;
    }
    if (event.key === "Enter" || (event.key === " " && !fromSearch)) {
      if (!open) {
        event.preventDefault();
        openMenu();
        return;
      }
      const highlighted = resolvedActiveIndex >= 0 ? filteredOptions[resolvedActiveIndex] : undefined;
      if (highlighted && !highlighted.disabled) {
        event.preventDefault();
        commitValue(highlighted);
      }
      return;
    }
    if (event.key === "Tab" && open) {
      closeMenu(false);
      return;
    }
    if (!fromSearch && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (!open) openMenu();
      handleTypeahead(event.key);
    }
  };

  const activeOptionId = open && resolvedActiveIndex >= 0 ? `${listboxId}-opt-${resolvedActiveIndex}` : undefined;

  const groupedEntries = useMemo(() => {
    const items: Array<{ type: "group"; label: string } | { type: "option"; option: DropdownOption; index: number }> = [];
    let currentGroup: string | undefined;
    filteredOptions.forEach((option, index) => {
      if (option.group && option.group !== currentGroup) {
        currentGroup = option.group;
        items.push({ type: "group", label: option.group });
      } else if (!option.group) {
        currentGroup = undefined;
      }
      items.push({ type: "option", option, index });
    });
    return items;
  }, [filteredOptions]);

  const menuNode = mounted && (portalHost ?? (typeof document !== "undefined" ? document.body : null))
    ? createPortal(
      <div
        ref={menuRef}
        className={`rr-dropdown-menu rr-dropdown-menu-${variant} ${menuClassName}`.trim()}
        data-state={presenceState}
        data-placement={metrics?.placement ?? "bottom"}
        data-align={align}
        style={metrics?.style}
        onMouseDown={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {searchable && (
          <div className="rr-dropdown-search">
            <MagnifyingGlass size={15} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => handleNavigationKey(event, true)}
            />
            {query && (
              <button
                type="button"
                className="rr-dropdown-search-clear"
                aria-label="Clear option search"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        <div
          ref={listRef}
          id={listboxId}
          className="rr-dropdown-list"
          role="listbox"
          aria-label={menuAriaLabel ?? ariaLabel ?? "Options"}
        >
          {groupedEntries.length === 0 ? (
            <div className="rr-dropdown-empty">No matching options</div>
          ) : (
            groupedEntries.map((entry) => {
              if (entry.type === "group") {
                return (
                  <div key={`group:${entry.label}`} className="rr-dropdown-group" role="presentation">
                    {entry.label}
                  </div>
                );
              }
              const { option, index } = entry;
              const isSelected = option.value === currentValue;
              const isHighlighted = index === resolvedActiveIndex;
              return (
                <button
                  key={`${option.value}:${index}`}
                  id={`${listboxId}-opt-${index}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  data-option-index={index}
                  data-value={option.value}
                  aria-selected={isSelected}
                  aria-disabled={option.disabled || undefined}
                  aria-label={option.ariaLabel}
                  disabled={option.disabled}
                  className={`rr-dropdown-option${isSelected ? " is-selected" : ""}${isHighlighted ? " is-highlighted" : ""}`}
                  onMouseEnter={() => {
                    if (!option.disabled) setActiveIndex(index);
                  }}
                  onClick={() => commitValue(option)}
                >
                  <span className="rr-dropdown-option-copy">
                    <span className="rr-dropdown-option-line">
                      <span className="rr-dropdown-option-label">{option.label}</span>
                      {option.badge && <span className="rr-dropdown-badge">{option.badge}</span>}
                    </span>
                    {option.description && <small className="rr-dropdown-option-desc">{option.description}</small>}
                  </span>
                  <span className="rr-dropdown-check" aria-hidden="true">
                    {isSelected && <Check size={15} weight="bold" />}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>,
      portalHost ?? document.body,
    )
    : null;

  return (
    <div ref={rootRef} className={`rr-dropdown rr-dropdown-${variant} ${className}`.trim()}>
      {name && <input type="hidden" name={name} value={currentValue} />}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        disabled={isDisabled}
        data-value={currentValue}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : ariaLabelledBy}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-busy={loading || undefined}
        className={`rr-dropdown-trigger rr-dropdown-trigger-${variant}${open ? " is-open" : ""} ${triggerClassName}`.trim()}
        onClick={() => {
          if (open) closeMenu(false);
          else openMenu();
        }}
        onKeyDown={(event) => handleNavigationKey(event, false)}
      >
        {renderTriggerContent ? (
          renderTriggerContent(selectedOption)
        ) : (
          <span className="rr-dropdown-value">
            {loading ? loadingLabel : (selectedOption?.label ?? placeholder)}
          </span>
        )}
        <span className="rr-dropdown-indicator" aria-hidden="true">
          {loading ? <Spinner size={15} /> : <CaretDown size={15} weight="bold" className="rr-dropdown-caret" />}
        </span>
      </button>
      {menuNode}
    </div>
  );
}
