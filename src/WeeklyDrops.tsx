import { ArrowRight, Backpack, CalendarStar, CheckCircle, Drop, Minus, Plus } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { allocateWeeklyDrops } from "./domain/weekly-drops";
import { MaterialAssetImage, Portrait } from "./PresentationParts";
import type { BootstrapResponse, WeeklyBoss } from "./shared/api";
import type { WeeklyDrops } from "./shared/scheduler";
import { conversionCount, nextClaimCost, possibleRewards, weeklyNeeds } from "./shared/weekly";
import { Spinner } from "./ui/Loading";

export function BossPortrait({ src }: { src: string }) {
  const [unavailable, setUnavailable] = useState(false);
  return <span className="boss-portrait" aria-hidden="true">
    {unavailable ? <CalendarStar weight="duotone" /> :
      <img src={src} alt="" loading="lazy" width={256} height={256} onError={() => setUnavailable(true)} />}
  </span>;
}

type FormProps = {
  boss: WeeklyBoss;
  editInventory: boolean;
  data: BootstrapResponse;
  busy: boolean;
  stale: boolean;
  error: string;
  onClose: () => void;
  onSave: (drops: WeeklyDrops) => Promise<void>;
};

export function EditWeeklyInventory({ boss, onEdit, disabled, label = "Edit inventory" }: {
  boss: WeeklyBoss; onEdit: (boss: WeeklyBoss) => void; disabled: boolean; label?: string;
}) {
  return <button type="button" className="weekly-inventory-button" disabled={disabled}
    aria-label={`${label} · ${boss.name}`} onClick={() => onEdit(boss)}>
    <Backpack size={16} weight="duotone" aria-hidden="true" />{label}
  </button>;
}

function AllocationPreview({ boss, data, stock }: Pick<FormProps, "boss" | "data"> & { stock: Map<string, number> }) {
  const needs = weeklyNeeds(boss, data.queue);
  if (!needs.length) return null;
  const allocations = allocateWeeklyDrops(stock, needs.map(({ drop, required }) => ({ materialId: drop.materialId, required })));
  return <section className="weekly-allocation" aria-label="Plan coverage" aria-live="polite">
    <h4>Plan coverage <span>With Dream Solvent</span></h4>
    {needs.map(({ plan, drop, required }, i) => {
      const { direct, missing, conversions } = allocations[i]!;
      return <div key={plan.id + ":" + drop.materialId}>
        <Portrait plan={plan} />
        <div><strong>{plan.name}</strong>
          <span>{direct} direct · {conversionCount(conversions)} to convert</span>
        </div>
        <div><strong>{required - missing} / {required}</strong>
          {missing ? <span>{missing} left</span> : <span className="covered">Covered</span>}
        </div>
      </div>;
    })}
  </section>;
}

export function WeeklyDropsForm({ boss, data, editInventory, busy, stale, error, onClose, onSave }: FormProps) {
  const prefix = useId();
  const [inventory] = useState(data.inventory);
  const [values, setValues] = useState<Record<string, string>>({});
  const field = editInventory ? "owned" : "received";
  const stock = new Map(boss.drops.map(({ materialId }) => [materialId, inventory[materialId]?.[0] ?? 0]));
  const rows = possibleRewards(boss).map((drop) => {
    const id = drop.materialId;
    const owned = stock.get(id) ?? 0;
    const value = values[id] ?? String(editInventory ? owned : 0);
    const quantity = Number(value);
    const total = editInventory ? quantity : owned + quantity;
    const invalid = !/^\d*$/.test(value) || !Number.isSafeInteger(total) || (editInventory && !value);
    if (!invalid) stock.set(id, total);
    return { ...drop, value, quantity, owned, total, invalid };
  });
  const invalid = rows.some((row) => row.invalid);
  const selected = rows.filter((row) => row.total !== row.owned && !row.invalid);
  const claimOnly = !editInventory && !boss.claim && !selected.length;
  const bossLevel = editInventory ? undefined : boss.claim ? boss.claim.bossLevel : boss.rate?.bossLevel;
  const disabled = busy || stale || invalid || (!claimOnly && !selected.length);
  const message = stale ? "The day or your data changed. Close and reopen to see the latest totals."
    : invalid ? "Enter a whole number of 0 or more for each drop." : error;
  return <form className="weekly-drops-form" onSubmit={(event) => {
    event.preventDefault();
    if (!disabled) void onSave(selected.map(({ materialId, quantity }) => ({ materialId, quantity })));
  }}>
    <div className="boss-banner">
      {boss.artwork && <BossPortrait src={boss.artwork} />}
      <div>
        <h3>{boss.name}{bossLevel && <small> · Lv. {bossLevel}</small>}</h3>
        {editInventory ? <span className="stock-caption">Owned across all plans</span> : boss.claim
          ? <span className="boss-claimed"><CheckCircle weight="fill" />Claimed · No extra Resin</span>
          : <span className="boss-price"><Drop weight="duotone" />{nextClaimCost(data.weekly)} Resin</span>}
      </div>
    </div>
    <p>{editInventory ? "Enter the totals in your bag. Saving won’t claim rewards or spend Resin."
      : boss.claim ? "Only enter drops you haven’t added to Inventory yet."
      : "Enter what you received or leave all amounts at 0 to record the run only."}</p>
    <div className="drop-list">
      {rows.map(({ materialId, name, imageUrl, quantity, value, owned, total, invalid }) => {
        const id = `${prefix}-${materialId}`;
        const set = (next: string) => setValues((prev) => ({ ...prev, [materialId]: next }));
        return <div key={materialId} className="drop-row" data-selected={total !== owned && !invalid}>
          <MaterialAssetImage src={imageUrl} materialId={materialId} />
          <label htmlFor={id}>
            {name}
            <span id={id + "-stock"}>{editInventory ? "Saved" : "Owned"} {owned.toLocaleString("en-US")}
              {!invalid && total !== owned && <strong><ArrowRight weight="bold" aria-label="to" />{total.toLocaleString("en-US")}</strong>}
            </span>
          </label>
          <div className="inv-input-shell has-stepper">
            <button className="inv-step-btn" type="button" aria-label={`Decrease ${name} ${field}`}
              disabled={busy || stale || invalid || !quantity} onClick={() => set(String(quantity - 1))}>
              <Minus size={15} weight="bold" />
            </button>
            <input id={id} inputMode="numeric" aria-label={`${name} ${field}`} aria-invalid={invalid}
              aria-describedby={id + "-stock"} autoComplete="off" disabled={busy || stale}
              value={value} onFocus={(event) => event.currentTarget.select()}
              onBlur={() => { if (!invalid) set(String(quantity)); }} onChange={(event) => set(event.currentTarget.value)} />
            <button className="inv-step-btn" type="button" aria-label={`Increase ${name} ${field}`}
              disabled={busy || stale || invalid || !Number.isSafeInteger(total + 1)} onClick={() => set(String(quantity + 1))}>
              <Plus size={15} weight="bold" />
            </button>
          </div>
        </div>;
      })}
    </div>
    {editInventory && !stale && <AllocationPreview boss={boss} data={data} stock={stock} />}
    {message && <p role="alert" className="form-message">{message}</p>}
    <div className="dialog-actions">
      <button type="button" className="subtle-button" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="primary" type="submit" disabled={disabled} aria-busy={busy}>
        {busy ? <Spinner /> : claimOnly ? <CheckCircle /> : <Backpack />}
        {busy ? "Saving…" : editInventory ? "Save inventory" : claimOnly ? "Mark done only" : "Add to Inventory"}
      </button>
    </div>
  </form>;
}
