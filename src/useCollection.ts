import { useId, useState } from "react";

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
  page: number;
  pageSize: number;
  pageCount: number;
  startIndex: number;
  endIndex: number;
  query: string;
  sortValue: string;
  activeFilterValues: ReadonlyArray<string>;
  sortOptions: ReadonlyArray<CollectionSortOption<T>>;
  filterOptions: ReadonlyArray<CollectionFilterOption<T>>;
  scrollId: string;
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
  setQuery: (query: string) => void;
  setSortValue: (sort: string) => void;
  toggleFilter: (filter: string) => void;
  clearFilters: () => void;
}>;

type CollectionConfig<T> = Readonly<{
  searchText: (item: T) => string;
  sortOptions: ReadonlyArray<CollectionSortOption<T>>;
  filterOptions?: ReadonlyArray<CollectionFilterOption<T>>;
  defaultSort: string;
  defaultFilters?: ReadonlyArray<string>;
}>;

export const collectionPageSizes = [10, 25, 50] as const;
const normalize = (value: string): string => value.trim().toLocaleLowerCase("en");

export function useCollection<T>(items: ReadonlyArray<T>, config: CollectionConfig<T>): CollectionModel<T> {
  const [requestedPage, setRequestedPage] = useState(1);
  const [pageSize, setPageSizeValue] = useState<number>(collectionPageSizes[0]);
  const [query, setQueryValue] = useState("");
  const [sortValue, setSort] = useState(config.defaultSort);
  const [activeFilterValues, setActiveFilterValues] = useState<ReadonlyArray<string>>(config.defaultFilters ?? []);
  const scrollId = useId();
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
  const sorted = filtered.map((item, index) => ({ item, index })).sort((left, right) => {
    const compared = selectedSort?.compare(left.item, right.item) ?? 0;
    return compared === 0 ? left.index - right.index : compared;
  }).map(({ item }) => item);
  const total = sorted.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const startIndex = total === 0 ? 0 : (page - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, total);
  const scrollToStart = (pageChanged: boolean): void => {
    const results = document.getElementById(scrollId);
    const pageScroller = results?.closest<HTMLElement>(".content");
    if (pageScroller) {
      if (!pageChanged) return;
      pageScroller.scrollTop = 0;
      pageScroller.focus({ preventScroll: true });
    } else if (results) results.scrollTop = 0;
  };
  const reset = (): void => { setRequestedPage(1); scrollToStart(false); };
  return {
    items: sorted.slice(startIndex, endIndex), sourceTotal: items.length, total, page, pageSize, pageCount, startIndex, endIndex,
    query, sortValue, activeFilterValues, sortOptions: config.sortOptions, filterOptions, scrollId,
    setPage: (nextPage) => {
      const destination = Math.min(Math.max(1, nextPage), pageCount);
      setRequestedPage(destination);
      if (destination !== page) scrollToStart(true);
    },
    setPageSize: (nextPageSize) => { setPageSizeValue(nextPageSize); reset(); },
    setQuery: (nextQuery) => { setQueryValue(nextQuery); reset(); },
    setSortValue: (nextSort) => { setSort(nextSort); reset(); },
    toggleFilter: (filter) => { setActiveFilterValues((values) => values.includes(filter) ? values.filter((value) => value !== filter) : [...values, filter]); reset(); },
    clearFilters: () => { setActiveFilterValues([]); reset(); },
  };
}
