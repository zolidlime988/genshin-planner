import { ArrowRight, Backpack, CalendarStar, CheckCircle, Drop, Minus, Plus } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { MaterialAssetImage } from "./PresentationParts";
import type { BootstrapResponse, WeeklyBoss } from "./shared/api";
import type { WeeklyDrops } from "./shared/scheduler";
import { nextClaimCost, possibleRewards } from "./shared/weekly";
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
  data: BootstrapResponse;
  busy: boolean;
  stale: boolean;
  error: string;
  onClose: () => void;
  onSave: (drops: WeeklyDrops) => Promise<void>;
};

export function WeeklyDropsForm({ boss, data, busy, stale, error, onClose, onSave }: FormProps) {
  const prefix = useId();
  const [inventory] = useState(data.inventory);
  const [values, setValues] = useState<Record<string, string>>({});
  const rows = possibleRewards(boss).map((drop) => {
    const id = drop.materialId;
    const value = values[id] ?? "0";
    const quantity = Number(value);
    const owned = inventory[id]?.[0] ?? 0;
    const invalid = !/^\d*$/.test(value) || !Number.isSafeInteger(owned + quantity);
    return { ...drop, value, quantity, owned, invalid };
  });
  const invalid = rows.some((row) => row.invalid);
  const selected = rows.filter((row) => row.quantity > 0 && !row.invalid);
  const claimOnly = !boss.claim && !selected.length;
  const disabled = busy || stale || invalid || (!!boss.claim && !selected.length);
  const message = stale ? "The day or your data changed. Close and reopen to see the latest totals."
    : invalid ? "Enter a whole number of 0 or more for each drop." : error;
  return <form className="weekly-drops-form" onSubmit={(event) => {
    event.preventDefault();
    if (!disabled) void onSave(selected.map(({ materialId, quantity }) => ({ materialId, quantity })));
  }}>
    <div className="boss-banner">
      {boss.artwork && <BossPortrait src={boss.artwork} />}
      <div>
        <h3>{boss.name}</h3>
        {boss.claim
          ? <span className="boss-claimed"><CheckCircle weight="fill" />Claimed · No extra Resin</span>
          : <span className="boss-price"><Drop weight="duotone" />{nextClaimCost(data.weekly)} Resin</span>}
      </div>
    </div>
    <p>{boss.claim ? "Only enter drops you haven’t added to Inventory yet."
      : "Enter what you received or leave all amounts at 0 to record the run only."}</p>
    <div className="drop-list">
      {rows.map(({ materialId, name, imageUrl, quantity, value, owned, invalid }) => {
        const id = `${prefix}-${materialId}`;
        const set = (next: string) => setValues((prev) => ({ ...prev, [materialId]: next }));
        return <div key={materialId} className="drop-row" data-selected={quantity > 0 && !invalid}>
          <MaterialAssetImage src={imageUrl} materialId={materialId} />
          <label htmlFor={id}>
            {name}
            <span id={id + "-stock"}>Owned {owned.toLocaleString("en-US")}
              {!invalid && quantity > 0 && <strong><ArrowRight weight="bold" aria-label="to" />{(owned + quantity).toLocaleString("en-US")}</strong>}
            </span>
          </label>
          <div className="inv-input-shell has-stepper">
            <button className="inv-step-btn" type="button" aria-label={`Decrease ${name} received`}
              disabled={busy || stale || invalid || !quantity} onClick={() => set(String(quantity - 1))}>
              <Minus size={15} weight="bold" />
            </button>
            <input id={id} inputMode="numeric" aria-label={`${name} received`} aria-invalid={invalid}
              aria-describedby={id + "-stock"} autoComplete="off" disabled={busy || stale}
              value={value} onFocus={(event) => event.currentTarget.select()}
              onBlur={() => { if (!invalid) set(String(quantity)); }} onChange={(event) => set(event.currentTarget.value)} />
            <button className="inv-step-btn" type="button" aria-label={`Increase ${name} received`}
              disabled={busy || stale || invalid || !Number.isSafeInteger(owned + quantity + 1)} onClick={() => set(String(quantity + 1))}>
              <Plus size={15} weight="bold" />
            </button>
          </div>
        </div>;
      })}
    </div>
    {message && <p role="alert" className="form-message">{message}</p>}
    <div className="dialog-actions">
      <button type="button" className="subtle-button" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="primary" type="submit" disabled={disabled} aria-busy={busy}>
        {busy ? <Spinner /> : claimOnly ? <CheckCircle /> : <Backpack />}
        {busy ? "Saving…" : claimOnly ? "Mark done only" : "Add to Inventory"}
      </button>
    </div>
  </form>;
}
