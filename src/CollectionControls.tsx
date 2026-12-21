import { ArrowsDownUp, CaretDown, FunnelSimple, MagnifyingGlass, X } from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { Dropdown } from "./ui/Dropdown";
import { Spinner } from "./ui/Loading";
import { usePresence } from "./ui/motion";
import type { CollectionFilterOption, CollectionModel } from "./useCollection";

const lowerLabel = (label: string): string => `${label.charAt(0).toLocaleLowerCase("en")}${label.slice(1)}`;

const resultSummary = <T,>(model: CollectionModel<T>): string => {
  if (model.total === 0) return model.sourceTotal === 0 ? "No items" : `No matching results · ${model.sourceTotal} total`;
  const range = `Showing ${model.visibleCount} of ${model.total}`;
  return model.total === model.sourceTotal
    ? range
    : `${range} ${model.total === 1 ? "result" : "results"} · ${model.sourceTotal} total`;
};

function CollectionToolbar<T>({ label, model }: { label: string; model: CollectionModel<T> }) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterRootRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const filterPopoverId = useId();
  const { mounted: filterMounted, state: filterState } = usePresence(filtersOpen, 165);

  const activeOptions = model.filterOptions.filter((option) => model.activeFilterValues.includes(option.value));
  const groups = new Map<string, Array<CollectionFilterOption<T>>>();
  model.filterOptions.forEach((option) => groups.set(option.group, [...(groups.get(option.group) ?? []), option]));
  const accessibleLabel = lowerLabel(label);

  const sortDropdownOptions = useMemo(
    () => model.sortOptions.map((option) => ({ value: option.value, label: option.label })),
    [model.sortOptions],
  );

  // Close Filters popover when clicking outside, pressing Escape, or focusing outside.
  useEffect(() => {
    if (!filtersOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && filterRootRef.current?.contains(event.target)) return;
      setFiltersOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setFiltersOpen(false);
      filterTriggerRef.current?.focus({ preventScroll: true });
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && filterRootRef.current?.contains(event.target)) return;
      setFiltersOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("focusin", handleFocusIn, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("focusin", handleFocusIn, true);
    };
  }, [filtersOpen]);

  return (
    <div className="collection-toolbar">
      <div className="collection-controls">
        <div className="collection-search">
          <MagnifyingGlass aria-hidden="true" />
          <input
            type="search"
            aria-label={`Search ${accessibleLabel}`}
            placeholder={`Search ${accessibleLabel}`}
            value={model.query}
            onChange={(event) => model.setQuery(event.currentTarget.value)}
          />
          {model.query && (
            <button
              type="button"
              aria-label={`Clear ${accessibleLabel} search`}
              onClick={() => model.setQuery("")}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="collection-select">
          <Dropdown
            ariaLabel={`Order ${accessibleLabel} by`}
            value={model.sortValue}
            options={sortDropdownOptions}
            onChange={(nextValue) => model.setSortValue(nextValue)}
            renderTriggerContent={(option) => <>
              <ArrowsDownUp aria-hidden="true" size={17} />
              <span className="rr-dropdown-value">{option?.label}</span>
            </>}
            menuMinWidth={210}
          />
        </div>
        {model.filterOptions.length > 0 && (
          <div className="collection-filter" ref={filterRootRef}>
            <button
              ref={filterTriggerRef}
              type="button"
              className={`${activeOptions.length > 0 ? "is-active" : ""}${filtersOpen ? " is-open" : ""}`.trim()}
              aria-label={`Filter ${accessibleLabel}`}
              aria-expanded={filtersOpen}
              aria-controls={filterMounted ? filterPopoverId : undefined}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <FunnelSimple aria-hidden="true" />
              Filters
              {activeOptions.length > 0 && <b>{activeOptions.length}</b>}
              <CaretDown size={13} weight="bold" aria-hidden="true" className="filter-caret" />
            </button>
            {filterMounted && (
              // Keep pointer focus inside until a label forwards its click to the checkbox.
              // Otherwise the focusable page (or dialog) closes the popover on mousedown.
              <div
                id={filterPopoverId}
                className="filter-popover"
                role="group"
                aria-label={`${label} filters`}
                tabIndex={-1}
                inert={filterState === "closing"}
                data-state={filterState}
              >
                {[...groups].map(([group, options]) => (
                  <fieldset key={group}>
                    <legend>{group}</legend>
                    {options.map((option) => (
                      <label key={option.value}>
                        <input
                          type="checkbox"
                          checked={model.activeFilterValues.includes(option.value)}
                          onChange={() => model.toggleFilter(option.value)}
                        />
                        {option.label}
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="collection-status">
        <span aria-live="polite">{resultSummary(model)}</span>
        {activeOptions.length > 0 && (
          <div className="active-filters" aria-label={`${label} active filters`}>
            {activeOptions.map((option) => (
              <button
                type="button"
                key={option.value}
                aria-label={`Remove ${option.label} filter`}
                onClick={() => model.toggleFilter(option.value)}
              >
                {option.label}
                <X aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              className="clear-filters"
              aria-label={`Clear all ${accessibleLabel} filters`}
              onClick={model.clearFilters}
            >
              Clear all
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function InfiniteScrollFooter<T>({
  label,
  model,
  surface,
  loadingSkeleton,
}: {
  label: string;
  model: CollectionModel<T>;
  surface: string;
  loadingSkeleton?: ReactNode;
}) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const remaining = Math.max(0, model.total - model.visibleCount);

  useEffect(() => {
    if (!model.hasMore || model.isLoadingMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver !== "function") return;

    const root = surface === "catalog"
      ? document.getElementById(model.scrollId)
      : sentinel.closest<HTMLElement>(".content");

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          model.loadMore();
        }
      },
      { root: root ?? null, rootMargin: "180px 0px", threshold: 0 },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [model, model.hasMore, model.isLoadingMore, model.scrollId, surface]);

  if (model.total === 0) return null;

  return (
    <div className="infinite-scroll-footer" aria-label={`${label} loading status`}>
      {model.isLoadingMore && (
        <div className="infinite-scroll-loading" role="status" aria-live="polite">
          {loadingSkeleton}
          <div className="infinite-scroll-pill">
            <Spinner size={15} />
            <span>Loading more {lowerLabel(label)}…</span>
          </div>
        </div>
      )}
      {model.hasMore && !model.isLoadingMore && (
        <div ref={sentinelRef} className="infinite-scroll-sentinel">
          <button
            type="button"
            className="subtle-button infinite-load-more"
            aria-label={`Load more ${lowerLabel(label)}`}
            onClick={model.loadMore}
          >
            Load more ({remaining} remaining)
          </button>
        </div>
      )}
      {!model.hasMore && model.total > model.batchSize && (
        <p className="infinite-scroll-end">All {model.total} items shown</p>
      )}
    </div>
  );
}

export function CollectionRegion<T>({
  label,
  model,
  surface,
  bodyClassName = "",
  emptyContent,
  loadingSkeleton,
  children,
}: {
  label: string;
  model: CollectionModel<T>;
  surface: string;
  bodyClassName?: string;
  emptyContent?: ReactNode;
  loadingSkeleton?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className={`collection-region collection-${surface}${model.hasMore ? " has-more" : ""}`}
      aria-label={`${label} collection`}
    >
      <CollectionToolbar label={label} model={model} />
      <div
        id={model.scrollId}
        className={`collection-results ${bodyClassName}`.trim()}
        role="region"
        aria-label={`${label} results`}
        tabIndex={surface === "catalog" || surface === "rates" ? 0 : undefined}
      >
        {model.total === 0 ? (
          emptyContent ?? (
            <div className="empty-results">
              <MagnifyingGlass size={28} aria-hidden="true" />
              <strong>No matching results</strong>
              <span>Try another search or clear a filter.</span>
            </div>
          )
        ) : (
          <>
            {children}
            {surface === "catalog" && (
              <InfiniteScrollFooter label={label} model={model} surface={surface} loadingSkeleton={loadingSkeleton} />
            )}
          </>
        )}
      </div>
      {surface !== "catalog" && (
        <InfiniteScrollFooter label={label} model={model} surface={surface} loadingSkeleton={loadingSkeleton} />
      )}
    </section>
  );
}
