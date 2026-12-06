export type MaterialTierMeta = Readonly<{
  label: string;
  short: string;
  title: string;
  rarity: 1 | 2 | 3 | 4 | 5;
}>;

const MATERIAL_TIER_META: Readonly<Record<string, ReadonlyArray<MaterialTierMeta>>> = {
  gem: [
    { label: "Tier 1", short: "T1", title: "Sliver", rarity: 2 },
    { label: "Tier 2", short: "T2", title: "Fragment", rarity: 3 },
    { label: "Tier 3", short: "T3", title: "Chunk", rarity: 4 },
    { label: "Tier 4", short: "T4", title: "Gemstone", rarity: 5 },
  ],
  "talent-book": [
    { label: "Tier 1", short: "T1", title: "Teachings", rarity: 2 },
    { label: "Tier 2", short: "T2", title: "Guide", rarity: 3 },
    { label: "Tier 3", short: "T3", title: "Philosophies", rarity: 4 },
  ],
  "weapon-domain": [
    { label: "Tier 1", short: "T1", title: "Tier 1 (2-star)", rarity: 2 },
    { label: "Tier 2", short: "T2", title: "Tier 2 (3-star)", rarity: 3 },
    { label: "Tier 3", short: "T3", title: "Tier 3 (4-star)", rarity: 4 },
    { label: "Tier 4", short: "T4", title: "Tier 4 (5-star)", rarity: 5 },
  ],
  "weapon-ascension": [
    { label: "Tier 1", short: "T1", title: "Tier 1 (2-star)", rarity: 2 },
    { label: "Tier 2", short: "T2", title: "Tier 2 (3-star)", rarity: 3 },
    { label: "Tier 3", short: "T3", title: "Tier 3 (4-star)", rarity: 4 },
    { label: "Tier 4", short: "T4", title: "Tier 4 (5-star)", rarity: 5 },
  ],
  "enemy-drop": [
    { label: "Tier 1", short: "T1", title: "Tier 1 (1-star)", rarity: 1 },
    { label: "Tier 2", short: "T2", title: "Tier 2 (2-star)", rarity: 2 },
    { label: "Tier 3", short: "T3", title: "Tier 3 (3-star)", rarity: 3 },
  ],
};

export function getMaterialTierMeta(kind: string, index: number): MaterialTierMeta {
  const custom = MATERIAL_TIER_META[kind]?.[index];
  if (custom) return custom;
  const fallbackRarity = Math.min(5, Math.max(1, index + 2)) as 1 | 2 | 3 | 4 | 5;
  return {
    label: `Tier ${index + 1}`,
    short: `T${index + 1}`,
    title: `Tier ${index + 1}`,
    rarity: fallbackRarity,
  };
}

// Display the highest grade first while keeping Tier 1 at index 0 in saved amounts.
export function descendingTierIndices(count: number): number[] {
  return Array.from({ length: count }, (_, position) => count - 1 - position);
}

export function tierOneEquivalent(amounts: readonly number[]): number {
  return amounts.reduce((total, amount, index) => total + amount * 3 ** index, 0);
}

export function formatAmountInput(value: number): string {
  return Math.max(0, Math.floor(value)).toLocaleString("en-US");
}

export function formatCompactAmount(value: number): string | null {
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return `${millions >= 100 ? Math.round(millions) : Number(millions.toFixed(millions >= 10 ? 1 : 2))}M`;
  }
  if (value >= 10_000) {
    const thousands = value / 1_000;
    return `${thousands >= 100 ? Math.round(thousands) : Number(thousands.toFixed(1))}K`;
  }
  return null;
}

export function parseAmountInput(raw: string): number {
  const cleaned = raw.trim().replaceAll(",", "").replaceAll(" ", "").toLowerCase();
  if (!cleaned) return 0;
  const shorthand = cleaned.match(/^(\d+(?:\.\d+)?)([km])$/);
  if (shorthand) {
    const base = Number(shorthand[1]);
    const multiplier = shorthand[2] === "m" ? 1_000_000 : 1_000;
    return Number.isFinite(base) ? Math.max(0, Math.round(base * multiplier)) : 0;
  }
  const digits = cleaned.replace(/[^\d]/g, "");
  if (!digits) return 0;
  const numeric = Number(digits);
  return Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
}

export function formatEditableDigits(raw: string): string {
  const trimmed = raw.trim();
  if (/[km.]/i.test(trimmed)) return raw.replace(/[^0-9.,kmKM]/g, "");
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("en-US");
}
