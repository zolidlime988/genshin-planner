import { expect, it } from "vitest";
import { parseAppOrigin } from "./app-origin";

it("keeps the full origin for LINE and only the hostname for Vite", () => {
  const origin = "https://planner.trycloudflare.com:8443";
  expect(parseAppOrigin(origin)).toMatchObject({ origin, hostname: "planner.trycloudflare.com" });
});

it.each([
  undefined,
  "",
  "planner.trycloudflare.com",
  "http://planner.trycloudflare.com",
  "https://.trycloudflare.com",
  "https://*.trycloudflare.com",
  "https://planner.trycloudflare.com/",
  "https://planner.trycloudflare.com/settings",
  "https://planner.trycloudflare.com@other.test",
])("does not allow %s as an app origin", (value) => {
  expect(parseAppOrigin(value)).toBeNull();
});
