import { useCallback, useEffect, useId, useRef, useState } from "react";

import { supportsExitMotion } from "./ui/motion";

export type CollectionSortOption<T> = Readonly<{
  value: string;
  label: string;
  compare: (left: T, right: T) => number;
}>;

export type CollectionFilterOption<T> = Readonly<{
  value: string;
  label: string;
  group: string;
  matches: (item: T) => boolean;
}>;

export type CollectionModel<T> = Readonly<{
  items: ReadonlyArray<T>;
  sourceTotal: number;
  total: number;
  visibleCount: number;
  batchSize: number;
  hasMore: boolean;
  isLoadingMore: boolean;
  query: string;
  sortValue: string;
  activeFilterValues: ReadonlyArray<string>;
  sortOptions: ReadonlyArray<CollectionSortOption<T>>;
  filterOptions: ReadonlyArray<CollectionFilterOption<T>>;
  scrollId: string;
  loadMore: () => void;
  ensureVisible: (count: number) => void;
  setQuery: (query: string) => void;
  setSortValue: (sort: string) => void;
  toggleFilter: (filter: string) => void;
  clearFilters: () => void;
}>;

export type CollectionSnapshot = Pick<CollectionModel<unknown>, "query" | "sortValue" | "activeFilterValues" | "visibleCount">;

type CollectionConfig<T> = Readonly<{
  searchText: (item: T) => string;
  sortOptions: ReadonlyArray<CollectionSortOption<T>>;
  filterOptions?: ReadonlyArray<CollectionFilterOption<T>>;
  defaultSort: string;
  defaultFilters?: ReadonlyArray<string>;
  batchSize?: number;
  initial?: CollectionSnapshot | undefined;
}>;

export const DEFAULT_COLLECTION_BATCH_SIZE = 10;
const CLIENT_BATCH_DELAY_MS = 220;
const normalize = (value: string): string => value.trim().toLocaleLowerCase("en");

export function useCollection<T>(items: ReadonlyArray<T>, config: CollectionConfig<T>): CollectionModel<T> {
  const batchSize = config.batchSize ?? DEFAULT_COLLECTION_BATCH_SIZE;
  const [requestedVisible, setRequestedVisible] = useState(config.initial?.visibleCount ?? batchSize);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [query, setQueryValue] = useState(config.initial?.query ?? "");
  const [sortValue, setSort] = useState(config.initial?.sortValue ?? config.defaultSort);
  const [activeFilterValues, setActiveFilterValues] = useState<ReadonlyArray<string>>(config.initial?.activeFilterValues ?? config.defaultFilters ?? []);
  const scrollId = useId();
  const loadTimerRef = useRef<number | null>(null);

  const filterOptions = config.filterOptions ?? [];
  const normalizedQuery = normalize(query);
  const selectedFilters = filterOptions.filter((option) => activeFilterValues.includes(option.value));
  const selectedGroups = new Map<string, Array<CollectionFilterOption<T>>>();
  selectedFilters.forEach((option) => selectedGroups.set(option.group, [...(selectedGroups.get(option.group) ?? []), option]));

  const filtered = items.filter((item) => {
    if (normalizedQuery && !normalize(config.searchText(item)).includes(normalizedQuery)) return false;
    return [...selectedGroups.values()].every((group) => group.some((option) => option.matches(item)));
  });

  const selectedSort = config.sortOptions.find((option) => option.value === sortValue) ?? config.sortOptions[0];
  const sorted = filtered
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const compared = selectedSort?.compare(left.item, right.item) ?? 0;
      return compared === 0 ? left.index - right.index : compared;
    })
    .map(({ item }) => item);

  const total = sorted.length;
  const visibleCount = Math.min(requestedVisible, total);
  const hasMore = visibleCount < total;

  const cancelPendingLoad = useCallback(() => {
    if (loadTimerRef.current !== null) {
      window.clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }
    setIsLoadingMore(false);
  }, []);

  useEffect(() => cancelPendingLoad, [cancelPendingLoad]);

  const scrollToStart = useCallback((): void => {
    const results = document.getElementById(scrollId);
    const catalogScrollable = results?.closest(".collection-catalog");
    if (!results) return;
    if (catalogScrollable) {
      results.scrollTop = 0;
      return;
    }
    // A sticky search still needs to reveal the first match after a long scroll.
    const page = results.closest<HTMLElement>(".content");
    const collection = results.closest(".collection-region");
    if (page && collection) {
      const offset = collection.getBoundingClientRect().top - page.getBoundingClientRect().top;
      if (offset < 0) page.scrollTop += offset;
    }
  }, [scrollId]);

  const reset = useCallback((): void => {
    cancelPendingLoad();
    setRequestedVisible(batchSize);
    scrollToStart();
  }, [batchSize, cancelPendingLoad, scrollToStart]);

  const loadMore = useCallback((): void => {
    if (!hasMore || isLoadingMore) return;
    if (!supportsExitMotion()) {
      setRequestedVisible((current) => Math.min(total, current + batchSize));
      return;
    }
    setIsLoadingMore(true);
    loadTimerRef.current = window.setTimeout(() => {
      loadTimerRef.current = null;
      setRequestedVisible((current) => Math.min(total, current + batchSize));
      setIsLoadingMore(false);
    }, CLIENT_BATCH_DELAY_MS);
  }, [batchSize, hasMore, isLoadingMore, total]);

  const ensureVisible = useCallback((count: number): void => {
    if (count <= 0) return;
    setRequestedVisible((current) => Math.max(current, count));
  }, []);

  return {
    items: sorted.slice(0, visibleCount),
    sourceTotal: items.length,
    total,
    visibleCount,
    batchSize,
    hasMore,
    isLoadingMore,
    query,
    sortValue,
    activeFilterValues,
    sortOptions: config.sortOptions,
    filterOptions,
    scrollId,
    loadMore,
    ensureVisible,
    setQuery: (nextQuery) => {
      setQueryValue(nextQuery);
      reset();
    },
    setSortValue: (nextSort) => {
      setSort(nextSort);
      reset();
    },
    toggleFilter: (filter) => {
      setActiveFilterValues((values) => (values.includes(filter) ? values.filter((value) => value !== filter) : [...values, filter]));
      reset();
    },
    clearFilters: () => {
      setActiveFilterValues([]);
      reset();
    },
  };
}
