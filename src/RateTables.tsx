import { ArrowDown, ArrowUp, CaretUpDown, ShieldChevron } from "@phosphor-icons/react";

import { CollectionRegion } from "./CollectionControls";
import { PageHeader } from "./PresentationParts";
import type { DomainRate, EliteBossRate, WeeklyBossRate } from "./domain/rates";
import { compareText, formatNumber } from "./presentation";
import type { BootstrapResponse } from "./shared/api";
import { RateTableRowsSkeleton } from "./ui/Loading";
import { useListMotion } from "./ui/motion";
import { useCollection, type CollectionSortOption } from "./useCollection";

const activityNames: Record<string, string> = {
  domainMastery: "Mastery", domainForgery: "Forgery", eliteBoss: "Elite boss", weeklyBoss: "Weekly boss",
};
const families = { Domains: ["domainMastery", "domainForgery"], Bosses: ["eliteBoss", "weeklyBoss"] };
type Rate = Partial<DomainRate & EliteBossRate & WeeklyBossRate>;
type Capture = BootstrapResponse["capturedRates"][number];

function displayRow(set: Capture, row: Capture["rows"][number]) {
  const value = JSON.parse(row.payload) as Rate;
  const material = value.bossMaterial ?? value.weeklyMaterial;
  const grades = value.grades ?? [];
  const tier = row.family === "eliteBoss" ? "WL" : row.family === "weeklyBoss" ? "AR" : "DL";
  const sample = value.sampleRuns == null ? "—" : formatNumber(value.sampleRuns);
  const activity = activityNames[row.family] ?? row.family;
  const range = (min?: number | null, max?: number | null) =>
    min == null || max == null ? "Unavailable" : `${min}–${max}`;
  return {
    id: [set.version, row.family, row.key].join("-"),
    activity, family: row.family, sample,
    tier: `${tier} ${row.key}`, level: Number(row.key),
    runs: value.sampleRuns ?? 0,
    cost: value.resinCost ?? value.standardResinCost,
    yield: grades[0]?.mean ?? material?.mean ?? 0,
    mean: grades.length > 0
      ? grades.map((grade) => `T${grade.grade} ${grade.mean}`).join(" · ")
      : material ? `${material.mean} ${value.bossMaterial ? "boss" : "weekly"} · ${value.gemEquivalentMean ?? "—"} gem eq.` : "—",
    range: grades.length > 0
      ? grades.map((grade) => range(grade.min, grade.max)).join(" · ")
      : range(material?.min, material?.max),
    search: [activity, tier, row.key, sample, set.source, row.payload].join(" "),
  };
}

type Row = ReturnType<typeof displayRow>;
type SortableColumn = {
  id: string;
  label: string;
  compare: (left: Row, right: Row) => number;
  highestFirst?: boolean;
};

const columns: readonly SortableColumn[] = [
  { id: "activity", label: "Activity", compare: (a, b) => compareText(a.activity, b.activity) },
  { id: "tier", label: "Tier", compare: (a, b) => a.level - b.level },
  { id: "runs", label: "Runs sampled", compare: (a, b) => a.runs - b.runs, highestFirst: true },
  { id: "resin", label: "Resin", compare: (a, b) => (a.cost ?? 0) - (b.cost ?? 0) },
  { id: "yield", label: "Captured mean", compare: (a, b) => a.yield - b.yield, highestFirst: true },
];
const sortOptions: CollectionSortOption<Row>[] = [
  { value: "captured", label: "Captured order", compare: () => 0 },
  ...columns.flatMap(({ id, label, compare, highestFirst }) => {
    const asc = id === "activity" ? "A to Z" : "Lowest";
    const desc = id === "activity" ? "Z to A" : "Highest";
    const low = { value: id + "-asc", label: label + " · " + asc, compare };
    const high = { value: id + "-desc", label: label + " · " + desc, compare: (a: Row, b: Row) => compare(b, a) };
    return highestFirst ? [high, low] : [low, high];
  }),
];

export function RatesPage({ data, kind }: { data: BootstrapResponse; kind: keyof typeof families }) {
  const list = useListMotion<HTMLTableSectionElement>();
  const rows = data.capturedRates.flatMap((set) => set.rows
    .filter(({ family }) => families[kind].includes(family))
    .map((row) => displayRow(set, row)));
  const collection = useCollection(rows, {
    searchText: (row) => row.search,
    sortOptions,
    filterOptions: families[kind].map((family) => ({
      value: "activity:" + family, label: activityNames[family] ?? family,
      group: "Activity", matches: (row) => row.family === family,
    })),
    defaultSort: "captured",
  });
  const title = kind === "Domains" ? "Domain drop rates" : "Boss drop rates";
  return <div className="data-page">
    <PageHeader eyebrow="Farming reference" title={title} />
    <div className="provenance">
      <ShieldChevron aria-hidden="true" />
      <div>
        <strong>{data.capturedRates[0]?.source ?? "Capture source unavailable"}</strong>
        <span>Artifacts and Domains of Blessing are excluded. Ranges show the lowest and highest recorded drops.</span>
      </div>
    </div>
    <CollectionRegion label={kind + " rate table"} model={collection} surface="rates"
      bodyClassName="rate-table-wrap" loadingSkeleton={<RateTableRowsSkeleton count={4} columns={6} />}>
      <table aria-label={title}>
        <thead><tr>
          {columns.map(({ id, label, highestFirst }) => {
            const asc = collection.sortValue === id + "-asc";
            const desc = collection.sortValue === id + "-desc";
            const direction = asc || (!desc && highestFirst) ? "-desc" : "-asc";
            const Indicator = asc ? ArrowUp : desc ? ArrowDown : CaretUpDown;
            return <th key={id} scope="col" aria-sort={asc ? "ascending" : desc ? "descending" : undefined}>
              <button type="button" onClick={() => collection.setSortValue(id + direction)}>
                {label}<Indicator aria-hidden="true" size={14} weight="bold" />
              </button>
            </th>;
          })}
          <th scope="col">Observed range</th>
        </tr></thead>
        <tbody ref={list}>{collection.items.map((row) => <tr key={row.id}>
          <td>{row.activity}</td>
          <td><span className="rate-tier">{row.tier}</span></td>
          <td>{row.sample}</td>
          <td>{row.cost ?? "—"}</td>
          <td>{row.mean}</td>
          <td>{row.range}</td>
        </tr>)}</tbody>
      </table>
    </CollectionRegion>
  </div>;
}
