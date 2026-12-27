import { ArrowRight, Backpack, CheckCircle, Info, WarningCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { Api } from "./App";
import { MaterialAssetImage, PortraitImage } from "./PresentationParts";
import { formatNumber, materialName, sum } from "./presentation";
import type { ApiInventoryItem, ApiQueueItem, BootstrapResponse } from "./shared/api";
import { characterChanged, legalProgressionPoint, materialUsePath, talentCap, type MaterialCost, type MaterialPreview, type Upgrade } from "./shared/material-use";
import type { ProgressionPoint } from "./shared/progression";
import { conversionCount } from "./shared/weekly";
import { descendingTierIndices } from "./ui/amount-format";
import { Dropdown } from "./ui/Dropdown";
import { Skeleton, Spinner } from "./ui/Loading";
import { Tooltip } from "./ui/Tooltip";
import "./use-materials.css";

type Props = {
  plan: ApiQueueItem;
  revision: number;
  data: BootstrapResponse;
  client: Api;
  busy: boolean;
  closing: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onApply: (upgrade: Upgrade) => Promise<void>;
};

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => i + from);
const talentLabels = ["Normal Attack", "Skill", "Burst"];

function Step({ label, name, current, value, target, options, disabled, onChange }: {
  label: string; name: string; current: number; value: number; target: number;
  options: number[]; disabled: boolean; onChange: (next: number) => void;
}) {
  return <div className="upgrade-step" data-changed={current !== value}>
    <span>{label}</span>
    <span>{current}</span>
    <ArrowRight aria-hidden="true" />
    <Dropdown variant="compact" ariaLabel={name} value={String(value)} menuMinWidth={96}
      disabled={disabled || options.length < 2} onChange={next => onChange(Number(next))}
      options={options.map(n => ({ value: String(n), label: String(n) }))} />
    <span>{target}</span>
  </div>;
}

// Keep both choices at an ascension boundary (for example Lv. 20 before and after ascending).
function LevelSteps({ name, current, value, target, disabled, change }: {
  name: string; current: ProgressionPoint; value: ProgressionPoint; target: ProgressionPoint;
  disabled: boolean; change: (next: ProgressionPoint) => void;
}) {
  const levels = range(current.level, target.level);
  const phases = range(current.ascension, target.ascension);
  const legalLevels = (phase: number) => levels.filter(level => legalProgressionPoint(level, phase));
  const legalPhases = (level: number) => phases.filter(phase => legalProgressionPoint(level, phase));
  const nearest = (options: number[], n: number) => Math.max(options[0]!, Math.min(n, options.at(-1)!));
  return <>
    <Step label="Level" name={`${name} level`} current={current.level} value={value.level} target={target.level}
      options={levels.filter(level => legalPhases(level).length)} disabled={disabled}
      onChange={level => change({ level, ascension: nearest(legalPhases(level), value.ascension) })} />
    <Step label="Ascension" name={`${name} ascension`} current={current.ascension} value={value.ascension} target={target.ascension}
      options={phases.filter(phase => legalLevels(phase).length)} disabled={disabled}
      onChange={ascension => change({ ascension, level: nearest(legalLevels(ascension), value.level) })} />
  </>;
}

function StepHeading({ label, name, image, reset, toTarget, disabled }: {
  label: string; name: string; image: string | null; reset: (() => void) | null; toTarget: (() => void) | null; disabled: boolean;
}) {
  return <>
    <div className="upgrade-heading">
      <PortraitImage src={image} />
      <div><small>{label}</small><h3>{name}</h3></div>
      {toTarget && <button className="text-button" disabled={disabled} onClick={reset ?? toTarget}>
        {reset ? "Reset" : "Set to target"}
      </button>}
    </div>
    <div className="upgrade-columns"><span>Progress</span><span>Current</span><span /><span>Upgrade to</span><span>Target</span></div>
  </>;
}

function quantities(amounts: readonly number[]) {
  return descendingTierIndices(amounts.length).filter(i => amounts[i])
    .map(i => `T${i + 1}\u00a0×${formatNumber(amounts[i]!)}`).join(" · ");
}

function CraftingInfo({ name, cost }: { name: string; cost: MaterialCost }) {
  const { required, available, crafted, spend } = cost;
  const converted = conversionCount(cost.weeklyConversions);
  if (converted) return <Tooltip label={`Conversion details for ${name}`} triggerClassName="cost-craft-info"
    heading="Dream Solvent" content={`Use ${spend[0] ?? 0} directly and convert ${converted} from this boss. Each swap needs one Dream Solvent. Only the listed boss materials are deducted.`}>
    <Info size={17} weight="bold" aria-hidden="true" />
  </Tooltip>;
  if (!crafted.some(Boolean)) return null;
  // Stock used directly for the upgrade is included in the total but not in the recipe.
  const inputs = spend.map((amount, i) => amount - Math.min(available[i] ?? 0, required[i] ?? 0));
  return <Tooltip
    label={`Crafting details for ${name}`}
    triggerClassName="cost-craft-info"
    heading="3:1 Alchemy crafting"
    content={<>
      <div>{quantities(inputs)} → {quantities(crafted)}</div>
      <div className="craft-summary cost-craft-stock">Total from inventory<strong>{quantities(spend)}</strong></div>
    </>}
  >
    <Info size={17} weight="bold" aria-hidden="true" />
  </Tooltip>;
}

function CostAmount({ name, cost, index }: { name: string; cost: MaterialCost; index: number }) {
  const required = cost.required[index]!;
  const amount = formatNumber(required);
  const missing = cost.missing[index];
  if (!missing) return <b>{amount}</b>;
  const tier = cost.required.length > 1 ? ` T${index + 1}` : "";
  const short = formatNumber(missing);
  return <Tooltip
    label={`${name}${tier}, ${amount} required, ${short} short`}
    triggerClassName="cost-short-info"
    heading={`${short} more needed`}
    content={`${formatNumber(required - missing)} of ${amount} available${cost.weeklyConversions?.length ? " after conversion" : cost.crafted[index] ? " after crafting" : ""}`}
  >
    <WarningCircle size={16} weight="fill" aria-hidden="true" />
    {amount}
  </Tooltip>;
}

function CostRows({ cost, item, showTier }: {
  cost: MaterialCost; item: ApiInventoryItem | undefined; showTier: boolean;
}) {
  const { required, available } = cost;
  const tiers = descendingTierIndices(required.length).filter(i => required[i]);
  const name = item ? materialName(item) : cost.materialId;
  const family = item?.kind === "talent-book" ? name.replace(/^(Teachings|Guide|Philosophies) of /, "")
    : item?.kind === "gem" ? name.replace(/ (Sliver|Fragment|Chunk|Gemstone)$/, "") : name;
  return <tbody>
    {tiers.map((i, row) => <tr key={i}>
      {row === 0 && <th scope={tiers.length > 1 ? "rowgroup" : "row"} rowSpan={tiers.length} aria-label={family}>
        <div className="cost-material">
          <MaterialAssetImage src={item?.imageUrl ?? null} materialId={cost.materialId} />
          <span>{family}<CraftingInfo name={family} cost={cost} /></span>
        </div>
      </th>}
      {showTier && <td className="cost-tier">{required.length > 1 ? <span>T{i + 1}</span> : "—"}</td>}
      <td>{formatNumber((available[i] ?? 0) + (i === 0 ? conversionCount(cost.weeklyConversions) : 0))}</td>
      <td><CostAmount name={family} cost={cost} index={i} /></td>
    </tr>)}
  </tbody>;
}

function CostPreview({ preview, inventory, reserved }: {
  preview: MaterialPreview; inventory: BootstrapResponse["inventoryItems"]; reserved: boolean;
}) {
  const missing = preview.materials.filter(row => sum(row.missing) > 0);
  const ready = preview.materials.filter(row => sum(row.missing) === 0);
  const showTier = preview.materials.some(row => row.required.length > 1);
  const items = new Map(inventory.map(item => [item.materialId, item]));
  const conversions = preview.materials.flatMap(row => row.weeklyConversions ?? []);
  return <>
    <table className="cost-table" aria-label="Inventory costs">
      <thead><tr>
        <th scope="col">Material</th>
        {showTier && <th scope="col" className="cost-tier">Tier</th>}
        <th scope="col">Available</th>
        <th scope="col">Cost</th>
      </tr></thead>
      {[...missing, ...ready].map(cost =>
        <CostRows key={cost.materialId} cost={cost} item={items.get(cost.materialId)} showTier={showTier} />
      )}
    </table>
    {conversions.length > 0 && <div className="upgrade-hint weekly-conversion-cost">
      <strong>Convert with Dream Solvent ×{conversionCount(conversions)}</strong>
      {conversions.map(({ from, to, quantity }) =>
        <div key={from + ":" + to}>{items.get(from)?.name ?? from} ×{quantity} → {items.get(to)?.name ?? to} ×{quantity}</div>)}
    </div>}
    {reserved && <p className="upgrade-hint">Available amounts exclude stock reserved for earlier plans.</p>}
  </>;
}

type Quote = { upgrade: Upgrade; preview?: MaterialPreview; error?: string };

export function UseMaterials({ plan, revision, data, client, busy, closing, onClose, onApply, onRefresh }: Props) {
  const { current, target, weapon } = plan;
  const [upgrade, setUpgrade] = useState<Upgrade>({ character: current });
  const [quote, setQuote] = useState<Quote>();
  const { character } = upgrade;
  const upgradeCharacter = characterChanged(current, character);
  const changed = upgradeCharacter || !!upgrade.weapon;
  const stale = !closing && revision !== data.revision;
  const weaponNow = weapon && { level: weapon.currentLevel, ascension: weapon.currentAscension };
  const weaponGoal = weapon && { level: weapon.targetLevel, ascension: weapon.targetAscension };
  const cap = talentCap(character.ascension);

  useEffect(() => {
    if (!changed || stale || closing) return;
    let active = true;
    const timer = window.setTimeout(() => {
      client.send<MaterialPreview>("POST", materialUsePath(plan.id),
        { action: "preview", revision, ...upgrade })
        .then(preview => { if (active) setQuote({ upgrade, preview }); })
        .catch((error: unknown) => { if (active) setQuote({ upgrade, error: error instanceof Error ? error.message : "Could not check inventory." }); });
    }, 160);
    return () => { active = false; window.clearTimeout(timer); };
  }, [changed, client, closing, plan.id, revision, stale, upgrade]);

  // A response for an earlier selection must never enable the confirmation button.
  const result = quote?.upgrade === upgrade ? quote : undefined;
  const preview = result?.preview;
  const error = stale ? "Your plan or inventory changed. Refresh to review the new amounts." : result?.error;
  const pending = changed && !preview && !error;
  const changeWeapon = (next: ProgressionPoint) => setUpgrade(
    next.level === weaponNow?.level && next.ascension === weaponNow.ascension ? { character } : { character, weapon: next },
  );
  const changeCharacter = (point: ProgressionPoint) => {
    const talents = [...character.talents] as typeof character.talents;
    talents.forEach((n, i) => { talents[i] = Math.max(current.talents[i]!, Math.min(n, talentCap(point.ascension))); });
    setUpgrade({ ...upgrade, character: { ...point, talents } });
  };
  const missing = preview?.materials.filter(row => sum(row.missing) > 0).length ?? 0;
  return <div className="material-upgrade">
    <div className="upgrade-body">
      <div className="upgrade-choices">
        <section aria-label="Character upgrades">
          <StepHeading label="Character" name={plan.name} image={plan.imageUrl} disabled={busy}
            reset={upgradeCharacter ? () => setUpgrade({ ...upgrade, character: current }) : null}
            toTarget={characterChanged(current, target) ? () => setUpgrade({ ...upgrade, character: target }) : null} />
          <LevelSteps name="Character" current={current} target={target} value={character} disabled={busy} change={changeCharacter} />
          {talentLabels.map((label, i) => <Step key={label} label={label} name={label}
            current={current.talents[i]!} value={character.talents[i]!} target={target.talents[i]!}
            options={range(current.talents[i]!, Math.min(target.talents[i]!, cap))} disabled={busy}
            onChange={n => {
              const talents = [...character.talents] as typeof character.talents;
              talents[i] = n;
              setUpgrade({ ...upgrade, character: { ...character, talents } });
            }} />)}
          {target.talents.some(n => n > cap) && <p className="upgrade-hint">Ascension {character.ascension} allows base talents up to Lv. {cap}. Raise ascension to unlock more levels.</p>}
        </section>
        {weapon && weaponNow && weaponGoal && <section aria-label="Weapon upgrades">
          <StepHeading label={`Weapon · R${weapon.refinement}`} name={weapon.name} image={weapon.imageUrl} disabled={busy}
            reset={upgrade.weapon ? () => changeWeapon(weaponNow) : null}
            toTarget={weapon.currentLevel !== weapon.targetLevel || weapon.currentAscension !== weapon.targetAscension
              ? () => changeWeapon(weaponGoal) : null} />
          <LevelSteps name="Weapon" current={weaponNow} value={upgrade.weapon ?? weaponNow} target={weaponGoal}
            disabled={busy} change={changeWeapon} />
        </section>}
      </div>
      <section className="upgrade-preview" aria-label="Material costs" aria-busy={pending}>
        <div className="upgrade-heading">
          <Backpack size={22} weight="duotone" aria-hidden="true" />
          <h3>Inventory</h3>
          {preview && !error && <span className={preview.canApply ? "cost-ready" : "cost-short"} role="status">
            {preview.canApply ? <><CheckCircle /> Ready to use</> : <><WarningCircle /> {missing} {missing === 1 ? "material" : "materials"} short</>}
          </span>}
        </div>
        {error ? <div className="upgrade-empty"><p role="alert">{error}</p>
          <button className="subtle-button" disabled={busy} onClick={() => void onRefresh()}>Refresh planner</button></div>
        : pending ? <div className="upgrade-checking" role="status">
          <span><Spinner /> Checking materials…</span>
          {[1, 2, 3].map(i => <Skeleton key={i} height={42} radius={8} />)}
        </div>
        : preview ? <CostPreview preview={preview} inventory={data.inventoryItems} reserved={data.queue[0]?.id !== plan.id} />
        : <div className="upgrade-empty"><Backpack size={38} weight="duotone" aria-hidden="true" />
          <h3>Choose an upgrade</h3>
          <p>Increase a level, ascension or talent to see the materials and Mora you’ll use.</p>
        </div>}
      </section>
    </div>
    <div className="upgrade-footer">
      <span>{preview && !preview.canApply ? "Choose a smaller upgrade or add the missing materials in Inventory."
        : "Confirm to deduct materials and update Current. Your targets stay the same."}</span>
      <button className="subtle-button" onClick={onClose} disabled={busy}>Cancel</button>
      <button className="primary" disabled={busy || !!error || !preview?.canApply} aria-busy={busy || undefined} onClick={() => void onApply(upgrade)}>
        {busy ? <Spinner /> : <CheckCircle />} {busy ? "Saving…" : "Confirm upgrade"}
      </button>
    </div>
  </div>;
}
