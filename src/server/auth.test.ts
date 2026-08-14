import { describe, expect, it } from "vitest";

import { resolveIdentity } from "./auth";

const request = new Request("https://resin-runway.test/api/bootstrap");

describe("resolveIdentity", () => {
  it("allows the seeded identity only in the explicit development environment", async () => {
    await expect(resolveIdentity(request, {
      APP_ENV: "development",
      DEV_USER_EMAIL: "Demo@Resin.Runway ",
    })).resolves.toEqual({ id: "dev:demo@resin.runway", email: "demo@resin.runway" });
  });

  it("does not bypass Cloudflare Access in a staging Worker", async () => {
    await expect(resolveIdentity(request, {
      APP_ENV: "staging",
      DEV_USER_EMAIL: "demo@resin.runway",
    })).rejects.toMatchObject({ status: 503 });
  });
});
