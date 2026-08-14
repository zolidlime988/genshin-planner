/**
 * Versioned schedule fallback for released 7.0 Snezhnaya domains that are not
 * yet present in genshin-db. Sunday availability is added by the scheduler.
 */
const RELEASED_DOMAIN_SCHEDULES: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>> = {
  "7.0.0": {
    "104365": [1, 4], // Charity · Monday / Thursday
    "104368": [2, 5], // Fortitude · Tuesday / Friday
    "104371": [3, 6], // Glory · Wednesday / Saturday
  },
};

export function releasedDomainWeekdays(version: string, materialId: string): readonly number[] | null {
  return RELEASED_DOMAIN_SCHEDULES[version]?.[materialId] ?? null;
}
