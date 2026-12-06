// @vitest-environment node
import { describe, expect, it } from "vitest";
import { destination, isAdmin, resolveIdentity } from "./auth";

const subject = "U" + "a".repeat(32);
const config = { ADMIN_ACCOUNT_IDENTIFIER: "LINE", ADMIN_ACCOUNT_ID: subject };
const dev = {
  APP_ENV: "development",
  DEV_USER_EMAIL: "Demo@Resin.Runway ",
  RESIN_DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) } as unknown as D1Database,
};

describe("identity boundaries", () => {
  it("requires both exact admin settings", () => {
    expect(isAdmin(config, subject)).toBe(true);
    for (const settings of [
      {},
      { ADMIN_ACCOUNT_ID: subject },
      { ...config, ADMIN_ACCOUNT_IDENTIFIER: "EMAIL" },
      { ...config, ADMIN_ACCOUNT_ID: "other" },
    ])
      expect(isAdmin(settings, subject)).toBe(false);
  });
  it("allows the development profile only on loopback in development", async () => {
    const local = new Request("http://localhost:5173/api/bootstrap");
    expect(await resolveIdentity(local, dev)).toMatchObject({ id: "dev:demo@resin.runway", role: "user" });
    await expect(resolveIdentity(local, { ...dev, APP_ENV: "production" })).rejects.toMatchObject({ status: 401 });
    await expect(
      resolveIdentity(
        new Request("https://app.test/api", { headers: { "cf-access-jwt-assertion": "untrusted" } }),
        dev,
      ),
    ).rejects.toMatchObject({ status: 401 });
  });
  it("restricts post-login navigation to app paths", () => {
    expect(destination("/planner/in-progress")).toBe("/planner/in-progress");
    expect(destination("/?review=plan")).toBe("/?review=plan");
    expect(destination("/?review=plan&other=1")).toBe("/");
    for (const path of ["//other.test", "/\\other.test", "/api/auth/login", "/characters/%0d%0a", "https://other.test"])
      expect(destination(path)).toBe("/");
  });
});
