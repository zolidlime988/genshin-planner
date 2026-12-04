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
