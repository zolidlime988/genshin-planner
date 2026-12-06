import { describe, expect, it } from "vitest";

import worker from "./worker";

function incomingRequest(path: string): Parameters<typeof worker.fetch>[0] {
  return new Request(`http://localhost${path}`) as Parameters<typeof worker.fetch>[0];
}

const developmentEnv = { APP_ENV: "development", DEV_USER_EMAIL: "demo@resin.runway", RESIN_DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) } } as unknown as Env;

describe("Worker API foundation", () => {
  it("returns the health payload for GET /api/health", async () => {
    const response = await worker.fetch(
      incomingRequest("/api/health"),
      developmentEnv,
      {} as ExecutionContext,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok" });
  });

  it("returns the JSON API not-found payload for unmatched API paths", async () => {
    const response = await worker.fetch(
      incomingRequest("/api/unknown"),
      developmentEnv,
      {} as ExecutionContext,
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    await expect(response.json()).resolves.toMatchObject({ error: { code: "NOT_FOUND" } });
  });
});
