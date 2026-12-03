import { FunnelSimple, MagnifyingGlass, X } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";

import { collectionPageSizes, type CollectionFilterOption, type CollectionModel } from "./useCollection";

type PaginationToken = number | "ellipsis-start" | "ellipsis-end";
function paginationTokens(page: number, pageCount: number): ReadonlyArray<PaginationToken> {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, index) => index + 1);
  const visible = new Set([1, pageCount, page - 1, page, page + 1]);
  if (page <= 3) [1, 2, 3].forEach((value) => visible.add(value));
  if (page >= pageCount - 2) [pageCount - 2, pageCount - 1, pageCount].forEach((value) => visible.add(value));
  const pages = [...visible].filter((value) => value >= 1 && value <= pageCount).sort((left, right) => left - right);
  const tokens: PaginationToken[] = [];
  pages.forEach((visiblePage, index) => {
    const previous = pages[index - 1];
    if (previous !== undefined && visiblePage - previous > 1) tokens.push(previous === 1 ? "ellipsis-start" : "ellipsis-end");
    tokens.push(visiblePage);
  });
  return tokens;
}

const lowerLabel = (label: string): string => `${label.charAt(0).toLocaleLowerCase("en")}${label.slice(1)}`;
const resultSummary = <T,>(model: CollectionModel<T>): string => {
  if (model.total === 0) return model.sourceTotal === 0 ? "No items" : `No matching results · ${model.sourceTotal} total`;
  const range = `Showing ${model.startIndex + 1}–${model.endIndex} of ${model.total}`;
  return model.total === model.sourceTotal ? range : `${range} ${model.total === 1 ? "result" : "results"} · ${model.sourceTotal} total`;
};

function CollectionToolbar<T>({ label, model }: { label: string; model: CollectionModel<T> }) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeOptions = model.filterOptions.filter((option) => model.activeFilterValues.includes(option.value));
  const groups = new Map<string, Array<CollectionFilterOption<T>>>();
  model.filterOptions.forEach((option) => groups.set(option.group, [...(groups.get(option.group) ?? []), option]));
  const accessibleLabel = lowerLabel(label);
  return <div className="collection-toolbar">
    <div className="collection-controls">
      <div className="collection-search">
        <MagnifyingGlass aria-hidden="true" />
        <input type="search" aria-label={`Search ${accessibleLabel}`} placeholder={`Search ${accessibleLabel}`} value={model.query} onChange={(event) => model.setQuery(event.currentTarget.value)} />
        {model.query && <button type="button" aria-label={`Clear ${accessibleLabel} search`} onClick={() => model.setQuery("")}><X aria-hidden="true" /></button>}
      </div>
      <label className="collection-select">Order by
        <select aria-label={`Order ${accessibleLabel} by`} value={model.sortValue} onChange={(event) => model.setSortValue(event.currentTarget.value)}>{model.sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      </label>
      {model.filterOptions.length > 0 && <div className="collection-filter">
        <button type="button" className={activeOptions.length > 0 ? "is-active" : ""} aria-label={`Filter ${accessibleLabel}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}><FunnelSimple aria-hidden="true" />Filters{activeOptions.length > 0 && <b>{activeOptions.length}</b>}</button>
        {filtersOpen && <div className="filter-popover" role="group" aria-label={`${label} filters`}>{[...groups].map(([group, options]) => <fieldset key={group}><legend>{group}</legend>{options.map((option) => <label key={option.value}><input type="checkbox" checked={model.activeFilterValues.includes(option.value)} onChange={() => model.toggleFilter(option.value)} />{option.label}</label>)}</fieldset>)}</div>}
      </div>}
      <label className="collection-select collection-page-size">Items per page
        <select aria-label={`${label} items per page`} value={model.pageSize} onChange={(event) => model.setPageSize(Number(event.currentTarget.value))}>{collectionPageSizes.map((size) => <option key={size} value={size}>{size}</option>)}</select>
      </label>
    </div>
    <div className="collection-status">
      <span aria-live="polite">{resultSummary(model)}</span>
      {activeOptions.length > 0 && <div className="active-filters" aria-label={`${label} active filters`}>{activeOptions.map((option) => <button type="button" key={option.value} aria-label={`Remove ${option.label} filter`} onClick={() => model.toggleFilter(option.value)}>{option.label}<X aria-hidden="true" /></button>)}<button type="button" className="clear-filters" aria-label={`Clear all ${accessibleLabel} filters`} onClick={model.clearFilters}>Clear all</button></div>}
    </div>
  </div>;
}

function PaginationNavigation<T>({ label, model }: { label: string; model: CollectionModel<T> }) {
  if (model.pageCount <= 1) return null;
  return <nav className="pagination-navigation" aria-label={`${label} pagination`}>
    <button aria-label="Previous page" disabled={model.page === 1} onClick={() => model.setPage(model.page - 1)}>Previous</button>
    <div className="pagination-pages">{paginationTokens(model.page, model.pageCount).map((token) => typeof token === "number" ? <button key={token} aria-label={`Page ${token}`} aria-current={token === model.page ? "page" : undefined} onClick={() => model.setPage(token)}>{token}</button> : <span key={token} aria-hidden="true">…</span>)}</div>
    <span className="pagination-mobile-status">Page {model.page} of {model.pageCount}</span>
    <button aria-label="Next page" disabled={model.page === model.pageCount} onClick={() => model.setPage(model.page + 1)}>Next</button>
  </nav>;
}

export function CollectionRegion<T>({ label, model, surface, bodyClassName = "", emptyContent, children }: { label: string; model: CollectionModel<T>; surface: string; bodyClassName?: string; emptyContent?: ReactNode; children: ReactNode }) {
  const paginated = model.pageCount > 1;
  return <section className={`collection-region collection-${surface}${paginated ? " is-paginated" : ""}`} aria-label={`${label} collection`}>
    <CollectionToolbar label={label} model={model} />
    <div id={model.scrollId} className={`collection-results ${bodyClassName}`.trim()} role="region" aria-label={`${label} results`} tabIndex={surface === "catalog" || surface === "rates" ? 0 : undefined}>{model.total === 0 ? emptyContent ?? <div className="empty-results"><MagnifyingGlass size={28} aria-hidden="true" /><strong>No matching results</strong><span>Try another search or clear a filter.</span></div> : children}</div>
    <PaginationNavigation label={label} model={model} />
  </section>;
}
