import { ArrowDown, ArrowUp, CaretUpDown, Info, ShieldChevron } from "@phosphor-icons/react";

import { useEffect, useState } from "react";
import type { Api } from "./App";
import type { EliteSampleSummary } from "./shared/scheduler";
import { Link } from "react-router-dom";
import { Dropdown } from "./ui/Dropdown";
import { tierOneEquivalent } from "./ui/amount-format";
import { Tooltip } from "./ui/Tooltip";
import { CollectionRegion } from "./CollectionControls";
import { PageHeader } from "./PresentationParts";
import type { DomainRate, EliteBossRate, RateEvidence, WeeklyBossRate } from "./domain/rates";
import { compareText, formatNumber } from "./presentation";
import { calendarDate } from "./shared/activity";
import type { BootstrapResponse } from "./shared/api";
import { RateTableRowsSkeleton, Skeleton } from "./ui/Loading";
import { useListMotion } from "./ui/motion";
import { useCollection, type CollectionSortOption } from "./useCollection";

const activityNames: Record<string, string> = {
  domainMastery: "Mastery", domainForgery: "Forgery", eliteBoss: "Elite boss", weeklyBoss: "Weekly boss",
};
const families = { Domains: ["domainMastery", "domainForgery"], Bosses: ["eliteBoss", "weeklyBoss"] };
// Andrius uses a separate level scale from the weekly Trounce domains.
const activityOrder = [...families.Domains, ...families.Bosses, "andrius"];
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
  const level = value.bossLevel ?? value.worldLevel ?? (set.version === "personal" ? null : Number(row.key));
  const group = activityOrder.indexOf(value.kind === "andrius" ? value.kind : row.family);
  const tierText = value.kind === "trounce" ? `Lv. ${level} · AR ${value.minAdventureRank}+`
    : value.kind === "andrius" ? `Lv. ${level} · WL ${value.worldLevel}`
    : set.version === "personal" && row.family === "eliteBoss" ? `WL ${level}`
    : set.version === "personal" ? level ? `Lv. ${level}` : "Level unknown" : `${tier} ${row.key}`;
  const gems = value.gemEquivalentMean == null ? "" : ` · ${round(value.gemEquivalentMean)} gem eq.`;
  const range = (min?: number | null, max?: number | null) =>
    min == null || max == null ? "Unavailable" : `${min}–${max}`;
  return {
    id: [set.version, row.family, row.key].join("-"),
    activity, family: row.family, group, sample,
    tier: tierText, level, evidence: value.evidence,
    details: value.gemRuns == null ? "" : [
      ...(level === 9 ? [`3 drops × ${value.threes} · 4 drops × ${value.fours}`] : []),
      value.gemRuns ? `Gems from ${value.gemRuns} ${value.gemRuns === 1 ? "run" : "runs"}` : "Gems unreported",
    ].join(" · "),
    discount: value.discountedResinCost,
    runs: value.sampleRuns,
    cost: value.resinCost ?? value.standardResinCost,
    yield: grades.length ? tierOneEquivalent(grades.map(grade => grade.mean)) : material?.mean,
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
type Direction = 1 | -1;
function compareNumber(a: number | null | undefined, b: number | null | undefined, direction: Direction) {
  if (a == null) return b == null ? 0 : 1;
  if (b == null) return -1;
  return direction * (a - b);
}
const byTier = (a: Row, b: Row, direction: Direction = -1) =>
  a.group - b.group || compareNumber(a.level, b.level, direction) || compareText(a.activity, b.activity);

type SortableColumn = {
  id: string;
  label: string;
  compare: (left: Row, right: Row, direction: Direction) => number;
  highestFirst?: boolean;
};

const columns: readonly SortableColumn[] = [
  { id: "activity", label: "Activity", compare: (a, b, d) => d * compareText(a.activity, b.activity) },
  { id: "tier", label: "Tier", compare: byTier, highestFirst: true },
  { id: "runs", label: "Runs sampled", compare: (a, b, d) => compareNumber(a.runs, b.runs, d), highestFirst: true },
  { id: "resin", label: "Resin", compare: (a, b, d) => compareNumber(a.cost, b.cost, d) },
  { id: "yield", label: "Mean per run", compare: (a, b, d) =>
    a.group - b.group || compareNumber(a.yield, b.yield, d), highestFirst: true },
];

function rateSorts(kind: keyof typeof families, personal: boolean, variableCost: boolean): CollectionSortOption<Row>[] {
  const options: CollectionSortOption<Row>[] = [];
  for (const { id, label, compare, highestFirst } of columns) {
    if (id === "resin" && !variableCost) continue;
    const title = id === "yield" && kind === "Domains" ? "T1 equiv." : label;
    const low: CollectionSortOption<Row> = {
      value: id + "-asc", label: id === "tier" ? "Lowest tier by type" : title + (id === "activity" ? " · A to Z" : " · Lowest"),
      compare: (a, b) => compare(a, b, 1) || byTier(a, b),
    };
    const high: CollectionSortOption<Row> = {
      value: id + "-desc", label: id === "tier" ? "Highest tier by type" : title + (id === "activity" ? " · Z to A" : " · Highest"),
      compare: (a, b) => compare(a, b, -1) || byTier(a, b),
    };
    if (id === "tier") options.unshift(high, low);
    else if (highestFirst) options.push(high, low);
    else options.push(low, high);
  }
  if (personal) options.unshift({ value: "recent", label: "Latest drops", compare: (a, b) =>
    (b.evidence?.reviewedOn ?? "").localeCompare(a.evidence?.reviewedOn ?? "") || byTier(a, b) });
  return options;
}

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
  const variableCost = new Set(rows.map(row => row.cost)).size > 1;
  const personal = set?.version === "personal";
  const sortOptions = rateSorts(kind, personal, variableCost);
  const collection = useCollection(rows, {
    searchText: (row) => row.search,
    sortOptions,
    filterOptions: families[kind].filter(family => rows.some(row => row.family === family)).map((family) => ({
      value: "activity:" + family, label: activityNames[family] ?? family,
      group: "Activity", matches: (row) => row.family === family,
    })),
    defaultSort: sortOptions[0]!.value,
  });
  const byYield = collection.sortValue.startsWith("yield-");
  const grouped = byYield || collection.sortValue.startsWith("tier-");
  return <CollectionRegion label={kind + " rate table"} model={collection} surface="rates"
      bodyClassName="rate-table-wrap" loadingSkeleton={<RateTableRowsSkeleton count={4} columns={7} />}>
      <table aria-label={title}>
        <thead><tr>
          {columns.map(({ id, label, highestFirst }) => {
            if (id === "resin" && !variableCost) return <th key={id} scope="col">{label}</th>;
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
        <tbody ref={list}>{collection.items.map((row, index) => <tr key={row.id}
          className={grouped && index > 0 && row.group !== collection.items[index - 1]?.group ? "rate-group-start" : undefined}>
          <td>{row.activity}</td>
          <td><span className="rate-tier">{row.tier}</span></td>
          <td>{row.sample}</td>
          <td>{row.discount && `${row.discount} / `}{row.cost == null ? "—" : round(row.cost)}</td>
          <td>{row.mean}
            {kind === "Domains" && byYield && row.yield != null && <small className="rate-detail">{round(row.yield)} T1 equivalent</small>}
            {row.details && <small className="rate-detail">{row.details}</small>}
          </td>
          <td>{row.range}</td>
          <td><Source row={row} />
            {personal && row.evidence?.reviewedOn && <time className="rate-detail" dateTime={row.evidence.reviewedOn}>
              {calendarDate(row.evidence.reviewedOn)}
            </time>}
          </td>
        </tr>)}</tbody>
      </table>
    </CollectionRegion>;
}
