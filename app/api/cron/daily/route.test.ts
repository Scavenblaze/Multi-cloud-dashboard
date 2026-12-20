import { afterEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/test/db.test";
import * as alerts from "@/lib/alerts";
import { GET } from "./route";

setupTestDb({ resetEach: true });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/daily", { headers: authorization ? { authorization } : {} }));

const EMPTY_RUN = { checkedThrough: null, spikesFound: 0, newAlerts: 0, emails: [] };

describe("GET /api/cron/daily", () => {
  it("runs without a secret only off Vercel", async () => {
    const local = await call();
    expect(local.status).toBe(200);
    expect(await local.json()).toEqual(EMPTY_RUN);
    vi.stubEnv("VERCEL", "1");
    expect((await call()).status).toBe(401);
  });

  it("requires the exact bearer secret when CRON_SECRET is set", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    for (const header of [undefined, "Bearer wrong!", "Bearer s3cre", "s3cret", "bearer s3cret"]) {
      const res = await call(header);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
    const ok = await call("Bearer s3cret");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual(EMPTY_RUN);
  });

  it("asks for the daily update", async () => {
    const spy = vi.spyOn(alerts, "runAlertChecks");
    await call();
    expect(spy).toHaveBeenCalledWith({ daily: true });
  });

  it("hides internal errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(alerts, "runAlertChecks").mockRejectedValue(new Error("mongodb://user:password@host refused"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Alert checks failed. See the function logs." });
  });
});
