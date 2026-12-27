import { ArrowDown, ArrowUp, CaretUpDown, Info, ShieldChevron } from "@phosphor-icons/react";

import { useEffect, useState } from "react";
import type { Api } from "./App";
import type { EliteSampleSummary } from "./shared/scheduler";
import { Link } from "react-router-dom";
import { Dropdown } from "./ui/Dropdown";
import { Tooltip } from "./ui/Tooltip";
import { CollectionRegion } from "./CollectionControls";
import { PageHeader } from "./PresentationParts";
import type { DomainRate, EliteBossRate, RateEvidence, WeeklyBossRate } from "./domain/rates";
import { compareText, formatNumber } from "./presentation";
import type { BootstrapResponse } from "./shared/api";
import { RateTableRowsSkeleton, Skeleton } from "./ui/Loading";
import { useListMotion } from "./ui/motion";
import { useCollection, type CollectionSortOption } from "./useCollection";

const activityNames: Record<string, string> = {
  domainMastery: "Mastery", domainForgery: "Forgery", eliteBoss: "Elite boss", weeklyBoss: "Weekly boss",
};
const families = { Domains: ["domainMastery", "domainForgery"], Bosses: ["eliteBoss", "weeklyBoss"] };
type Rate = Partial<Omit<DomainRate & EliteBossRate & WeeklyBossRate, "sampleRuns">> & {
  sampleRuns?: number | null;
  gemRuns?: number; threes?: number; fours?: number;
  kind?: "trounce" | "andrius"; name?: string; bossLevel?: number | null; minAdventureRank?: number; evidence?: RateEvidence;
};
const round = (n: number, digits = 2) => Number(n.toFixed(digits));
type Capture = BootstrapResponse["capturedRates"][number];

function displayRow(set: Capture, row: Capture["rows"][number]) {
  const value = JSON.parse(row.payload) as Rate;
  const material = value.bossMaterial ?? value.weeklyMaterial;
  const grades = value.grades ?? [];
  const tier = row.family === "eliteBoss" ? "WL" : row.family === "weeklyBoss" ? "AR" : "DL";
  const sample = value.sampleRuns == null ? "—" : formatNumber(value.sampleRuns);
  const activity = value.name ?? (value.kind === "trounce" ? "Trounce domain" : value.kind === "andrius" ? "Andrius"
    : activityNames[row.family] ?? row.family);
  const level = value.bossLevel ?? value.worldLevel ?? (set.version === "personal" ? 0 : Number(row.key));
  const tierText = value.kind === "trounce" ? `Lv. ${level} · AR ${value.minAdventureRank}+`
    : value.kind === "andrius" ? `Lv. ${level} · WL ${value.worldLevel}`
    : set.version === "personal" && row.family === "eliteBoss" ? `WL ${level}`
    : set.version === "personal" ? level ? `Lv. ${level}` : "Level unknown" : `${tier} ${row.key}`;
  const gems = value.gemEquivalentMean == null ? "" : ` · ${round(value.gemEquivalentMean)} gem eq.`;
  const range = (min?: number | null, max?: number | null) =>
    min == null || max == null ? "Unavailable" : `${min}–${max}`;
  return {
    id: [set.version, row.family, row.key].join("-"),
    activity, family: row.family, sample,
    tier: tierText, level, evidence: value.evidence,
    details: value.gemRuns == null ? "" : [
      ...(level === 9 ? [`3 drops × ${value.threes} · 4 drops × ${value.fours}`] : []),
      value.gemRuns ? `Gems from ${value.gemRuns} ${value.gemRuns === 1 ? "run" : "runs"}` : "Gems unreported",
    ].join(" · "),
    discount: value.discountedResinCost,
    runs: value.sampleRuns ?? 0,
    cost: value.resinCost ?? value.standardResinCost,
    yield: grades[0]?.mean ?? material?.mean ?? 0,
    mean: grades.length > 0
      ? grades.map((grade) => `T${grade.grade} ${grade.mean}`).join(" · ")
      : material ? `${round(material.mean, 4)} ${value.bossMaterial ? "boss" : "weekly"}${gems}` : "—",
    range: grades.length > 0
      ? grades.map((grade) => range(grade.min, grade.max)).join(" · ")
      : range(material?.min, material?.max),
    search: [activity, activityNames[row.family], tierText, sample, set.source, row.payload, gems, material && round(material.mean, 4)].join(" "),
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
  { id: "yield", label: "Mean per run", compare: (a, b) => a.yield - b.yield, highestFirst: true },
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

export function RatesPage({ data, kind, client }: { data: BootstrapResponse; kind: keyof typeof families; client: Api }) {
  const [version, setVersion] = useState("v2");
  const sets = data.capturedRates.filter(set => kind === "Bosses" || set.version !== "personal");
  const set = sets.find(row => row.version === version) ?? sets[0];
  const title = kind === "Domains" ? "Domain drop rates" : "Boss drop rates";
  const community = kind === "Bosses" && version === "community";
  const personal = set?.version === "personal";
  const archive = set?.version === "v1";
  return <div className="data-page">
    <PageHeader eyebrow="Farming reference" title={title} />
    <div className="provenance">
      <ShieldChevron aria-hidden="true" />
      <div className="provenance-copy">
        <strong>{community ? "Resin Runway · WL 9 elite bosses" : set?.source ?? "Capture source unavailable"}</strong>
        <span>{kind === "Domains" ? "Artifacts and Domains of Blessing are excluded. Ranges are per grade. "
          : community ? "Only runs players chose to share count here. Planner estimates still use Drop Rate Master V2."
          : personal ? "Only recorded drops count. Elite bosses are grouped by material and World Level. Resin is the average paid per run. "
          : archive ? "Weekly samples grouped by AR can mix different boss levels. "
          : "WL 9 has limited data from 126 runs. Weekly rates use boss level. A dash means no sample count was published."}
          {(personal || archive) && "For comparison only."}</span>
      </div>
      {sets.length > 1 && <Dropdown className="rate-versions" ariaLabel="Drop rate data" align="end"
        value={community ? "community" : set?.version ?? ""} onChange={setVersion} options={[...sets.map(row => ({
          value: row.version, label: row.version === "v2" ? "Planner · V2" : row.version === "personal" ? "My drops" : "Archive · V1",
        })), ...(kind === "Bosses" ? [{ value: "community", label: "Community" }] : [])]} />}
    </div>
    {community ? <CommunityDrops client={client} /> : personal && !set?.rows.length ? <div className="paper weekly-empty">
      <h2>No drops recorded yet</h2>
      <Link to="/">Record elite boss drops on Dashboard</Link>
      <Link to="/weekly-bosses">Record drops in Weekly Bosses</Link>
    </div> : <RateGrid key={kind + set?.version} set={set} kind={kind} title={title} />}
  </div>;
}

const goal = 650;
function CommunityDrops({ client }: { client: Api }) {
  const [samples, setSamples] = useState<EliteSampleSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    client.get<EliteSampleSummary>("/api/rates/elite-wl9")
      .then(data => { if (active) setSamples(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [client, attempt]);
  if (failed) return <div className="paper weekly-empty" role="alert">Couldn’t load WL 9 samples.
    <button type="button" className="text-button" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</button>
  </div>;
  if (!samples) return <div className="paper elite-stats" aria-label="Loading WL 9 samples" aria-busy="true"><Skeleton width="100%" height={150} /></div>;
  const { runs, threes, fours, gemRuns, slivers, fragments, chunks, gemstones } = samples;
  return <section className="paper elite-stats" aria-label="WL 9 community stats">
    <h2>WL 9 runs <span>{formatNumber(runs)} / {goal}</span></h2>
    <progress aria-label="Community sample goal" max={goal} value={Math.min(runs, goal)} />
    {runs > 0 && <dl>
      <div><dt>Mean per run</dt><dd>{round((threes * 3 + fours * 4) / runs, 4)}</dd></div>
      <div><dt>3 materials</dt><dd>{formatNumber(threes)} <small>({round(threes * 100 / runs)}%)</small></dd></div>
      <div><dt>4 materials</dt><dd>{formatNumber(fours)} <small>({round(fours * 100 / runs)}%)</small></dd></div>
      <div><dt>Gem eq. per run</dt><dd>{gemRuns ? round((slivers + fragments * 3 + chunks * 9 + gemstones * 27) / gemRuns) : "—"}</dd></div>
    </dl>}
    {gemRuns > 0 && <p>Gems from {formatNumber(gemRuns)} {gemRuns === 1 ? "run" : "runs"} · Gemstone × {formatNumber(gemstones)} · Chunk × {formatNumber(chunks)} · Fragment × {formatNumber(fragments)} · Sliver × {formatNumber(slivers)}</p>}
    <p>To contribute, check an elite boss task on the <Link to="/">Dashboard</Link> at WL 9, enter your drops and select “Include in WL 9 community stats”.</p>
  </section>;
}

function Source({ row }: { row: Row }) {
  const { evidence } = row;
  if (!evidence) return <span>Archived</span>;
  const personal = evidence.kind === "Personal";
  const context = personal ? `Last claim · ${evidence.reviewedOn}`
    : `${evidence.confidence} confidence · Checked ${evidence.reviewedOn}`;
  const note = evidence.source === "Data Gathering" ? " Supplied capture. Link opens a historical summary." : "";
  return <div className="rate-source">
    {personal ? <Link to={row.family === "eliteBoss" ? "/" : "/weekly-bosses"}>Personal</Link>
      : <a href={evidence.url} target="_blank" rel="noreferrer">{evidence.kind}</a>}
    <Tooltip label={`${row.activity} ${row.tier} · ${context}`} heading={evidence.source} content={context + note}>
      <Info size={15} />
    </Tooltip>
  </div>;
}

function RateGrid({ set, kind, title }: { set: Capture | undefined; kind: keyof typeof families; title: string }) {
  const list = useListMotion<HTMLTableSectionElement>();
  const rows = set?.rows.filter(({ family }) => families[kind].includes(family)).map(row => displayRow(set, row)) ?? [];
  const collection = useCollection(rows, {
    searchText: (row) => row.search,
    sortOptions,
    filterOptions: families[kind].filter(family => rows.some(row => row.family === family)).map((family) => ({
      value: "activity:" + family, label: activityNames[family] ?? family,
      group: "Activity", matches: (row) => row.family === family,
    })),
    defaultSort: "captured",
  });
  return <CollectionRegion label={kind + " rate table"} model={collection} surface="rates"
      bodyClassName="rate-table-wrap" loadingSkeleton={<RateTableRowsSkeleton count={4} columns={7} />}>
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
          <th scope="col">Range</th>
          <th scope="col">Source</th>
        </tr></thead>
        <tbody ref={list}>{collection.items.map((row) => <tr key={row.id}>
          <td>{row.activity}</td>
          <td><span className="rate-tier">{row.tier}</span></td>
          <td>{row.sample}</td>
          <td>{row.discount && `${row.discount} / `}{row.cost == null ? "—" : round(row.cost)}</td>
          <td>{row.mean}{row.details && <small className="elite-details">{row.details}</small>}</td>
          <td>{row.range}</td>
          <td><Source row={row} /></td>
        </tr>)}</tbody>
      </table>
    </CollectionRegion>;
}
