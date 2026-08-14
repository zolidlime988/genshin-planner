import { describe, expect, it } from "vitest";

import { releasedDomainWeekdays } from "./domain-schedule-master";

describe("released domain schedule master", () => {
  it("provides the versioned Cryo Traveler book rotation without inventing unknown versions", () => {
    expect(releasedDomainWeekdays("7.0.0", "104365")).toEqual([1, 4]);
    expect(releasedDomainWeekdays("7.0.0", "104368")).toEqual([2, 5]);
    expect(releasedDomainWeekdays("7.0.0", "104371")).toEqual([3, 6]);
    expect(releasedDomainWeekdays("7.1.0", "104365")).toBeNull();
  });
});
