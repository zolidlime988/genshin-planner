import { ArrowRight, Backpack, CheckCircle, Drop, Plus, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { getEliteBossRate } from "./domain/rates";
import { MaterialAssetImage } from "./PresentationParts";
import { formatNumber, gradeName } from "./presentation";
import type { ApiDailyTask, BootstrapResponse, EliteMaterial } from "./shared/api";
import { maxGemEntry, type EliteDrops } from "./shared/scheduler";
import { Dropdown } from "./ui/Dropdown";
import { Spinner } from "./ui/Loading";
import "./elite-drops.css";

type Props = {
  task: ApiDailyTask; data: BootstrapResponse; busy: boolean; stale: boolean; error: string;
  onClose: () => void; onSave: (drops?: EliteDrops) => Promise<void>;
};
const familyName = (gem: EliteMaterial) => gem.name.replace(/ Sliver$/, "");
const emptyGems = (materialId: string) => ({ materialId, values: ["", "", "", ""] });
const amount = (value: string) => /^\d*$/.test(value) && Number(value) <= maxGemEntry ? Number(value) : NaN;

export function EliteDropsForm({ task, data, busy, stale, error, onClose, onSave }: Props) {
  const [initial] = useState(data);
  const [runs, setRuns] = useState(() => Array<number>(task.runs).fill(0));
  const [rows, setRows] = useState<ReturnType<typeof emptyGems>[]>([]);
  const [share, setShare] = useState(false);
  const { worldLevel, bossMaterialId, gemMaterialId } = task.elite!;
  const rate = getEliteBossRate(worldLevel);
  const rewards = initial.eliteMaterials ?? [];
  const material = rewards.find(row => row.materialId === bossMaterialId);
  const families = rewards.filter(row => row.kind === "gem");
  const remaining = families.filter(item => !rows.some(row => row.materialId === item.materialId));
  const next = remaining.find(row => row.materialId === gemMaterialId) ?? remaining[0];
  const owned = initial.inventory[bossMaterialId]?.[0] ?? 0;
  const total = runs.reduce((sum, n) => sum + n, 0);
  const invalid = rows.some(row => row.values.some((value, i) =>
    !Number.isSafeInteger(amount(value) + (initial.inventory[row.materialId]?.[i] ?? 0))));
  const gems: EliteDrops["gems"] = rows.flatMap(({ materialId, values }) => {
    const amounts = values.map(amount) as EliteDrops["gems"][number]["amounts"];
    return amounts.some(Boolean) ? [{ materialId, amounts }] : [];
  });
  const complete = runs.every(Boolean);
  const skip = !total && !gems.length && !invalid && !task.checked;
  const locked = busy || stale;
  const disabled = locked || invalid || (!complete && !skip) || !Number.isSafeInteger(owned + total);
  const message = stale ? "The day or your data changed. Close and reopen to see the latest totals."
    : invalid ? `Enter a whole number from 0 to ${maxGemEntry} per gem grade.` : error;
  if (rate.status === "blocked" || !material) return <p role="alert">Boss rewards unavailable. Refresh your tasks.</p>;
  const { min, max } = rate.rate.bossMaterial;
  return <form className="weekly-drops-form elite-drops-form" onSubmit={event => {
    event.preventDefault();
    if (!disabled) void onSave(skip ? undefined : { boss: runs, gems, share });
  }}>
    <div className="boss-banner">
      <MaterialAssetImage src={material.imageUrl} materialId={bossMaterialId} />
      <div>
        <h3>{material.name}</h3>
        <span className="boss-price">WL {worldLevel} · {task.runs} {task.runs === 1 ? "run" : "runs"} ·
          {task.checked ? <><CheckCircle weight="fill" />No extra Resin</> : <><Drop weight="duotone" />{task.resin} Resin</>}
        </span>
      </div>
    </div>
    <p>{task.checked ? "Enter only drops you haven’t added to Inventory yet."
      : "Select the quantity for each run. Leave all runs blank to mark done without drops."}</p>
    <div className="elite-runs">
      <div className="elite-stock">
        <strong>Boss material</strong>
        <span aria-live="polite">Owned {formatNumber(owned)}{total > 0 &&
          <><ArrowRight size={14} aria-label="to" /><b>{formatNumber(owned + total)}</b></>}</span>
      </div>
      {runs.map((value, i) => <div key={i} role="group" aria-label={`Run ${i + 1}`} className="elite-run">
        <span>Run {i + 1}</span>
        {[min, max].map(n => <button type="button" key={n} aria-pressed={value === n} disabled={locked}
          onClick={() => {
            if (value === n) setShare(false);
            setRuns(runs.map((prev, j) => i !== j ? prev : prev === n ? 0 : n));
          }}>{n}</button>)}
      </div>)}
    </div>
    {rows.length > 0 && <p>Enter gem totals for {task.runs === 1 ? "this run" : `all ${task.runs} runs`}, including every element.</p>}
    {rows.map(({ materialId, values }, index) => {
      const gem = families.find(item => item.materialId === materialId)!;
      const replace = (row: ReturnType<typeof emptyGems>) => setRows(rows.map((prev, i) => index === i ? row : prev));
      return <div key={index} className="elite-gems">
        <div className="elite-family">
          <MaterialAssetImage src={gem.imageUrl} materialId={materialId} />
          <Dropdown ariaLabel={`Gem family ${index + 1}`} variant="compact" value={materialId} disabled={locked}
            options={families.map(item => ({ value: item.materialId, label: familyName(item),
              disabled: item !== gem && !remaining.includes(item) }))}
            onChange={id => replace({ materialId: id, values })} />
          <button type="button" disabled={locked} aria-label={`Remove ${familyName(gem)}`}
            onClick={() => setRows(rows.filter((_, i) => index !== i))}><Trash /></button>
        </div>
        <div className="elite-tiers">
          {[3, 2, 1, 0].map(i => {
            const name = gradeName("gem", i);
            const stock = initial.inventory[materialId]?.[i] ?? 0;
            const final = stock + amount(values[i]!);
            return <label key={i}>{name}
              <input aria-label={`${familyName(gem)} ${name} received`} inputMode="numeric" autoComplete="off"
                value={values[i]} placeholder="0" disabled={locked} aria-invalid={!Number.isSafeInteger(final)}
                onFocus={event => event.currentTarget.select()}
                onChange={event => replace({ materialId, values: values.map((v, j) => i === j ? event.currentTarget.value : v) })} />
              <small>{formatNumber(stock)}{Number.isSafeInteger(final) && final > stock && ` → ${formatNumber(final)}`}</small>
            </label>;
          })}
        </div>
      </div>;
    })}
    {next && <button type="button" className="text-button elite-add-gem" disabled={locked}
      onClick={() => setRows([...rows, emptyGems(next.materialId)])}><Plus weight="bold" />
      {rows.length ? "Add another element" : "Add gems (optional)"}</button>}
    {worldLevel === 9 && <label className="elite-consent">
      <input type="checkbox" checked={share && complete} disabled={locked || !complete}
        onChange={event => setShare(event.currentTarget.checked)} />
      <span>Include in WL 9 community stats
        <small>Only combined drop counts are shown. Your account and Inventory stay private.</small>
      </span>
    </label>}
    {message ? <p role="alert" className="form-message">{message}</p> : !skip && !complete &&
      <p role="status">Select the boss material amount for each run.</p>}
    <div className="dialog-actions">
      <button type="button" className="subtle-button" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="primary" type="submit" disabled={disabled} aria-busy={busy}>
        {busy ? <Spinner /> : skip ? <CheckCircle /> : <Backpack />}
        {busy ? "Saving…" : skip ? "Mark done only" : "Add to Inventory"}
      </button>
    </div>
  </form>;
}
