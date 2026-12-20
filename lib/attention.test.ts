import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDb, setupTestDb } from "@/test/db.test";
import { dailySeries, insertCosts, insertResources } from "@/test/fixtures.test";
import { getAttention } from "./attention";
import { createBudget } from "./budgets";

setupTestDb();

afterEach(() => vi.unstubAllEnvs());

describe("getAttention", () => {
  beforeEach(clearDb);

  it("returns null when there's no billing data", async () => {
    expect(await getAttention()).toBeNull();
  });

  it("reports no untagged share when nothing was spent", async () => {
    await insertCosts(dailySeries("2026-11-01", 10, () => 0, { provider: "aws", team: "untagged" }));
    const a = (await getAttention())!;
    expect(a.untaggedShare).toBe(0);
    expect(a.untagged).toBe(0);
  });

  it("composes at-risk budgets, savings, the untagged share and the email flag", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test"); // make emailConfigured() true
    // 30 flat days ending 2026-11-30: web ₹100/day (3000), untagged ₹25/day (750),
    // plus an unattached disk billed ₹10/day (300) → last-30-day total 4050.
    await insertCosts([
      ...dailySeries("2026-11-01", 30, () => 100, { provider: "aws", team: "web" }),
      ...dailySeries("2026-11-01", 30, () => 25, { provider: "aws", team: "untagged" }),
      ...dailySeries("2026-11-01", 30, () => 10, { provider: "aws", team: "web", resourceId: "vol-free" }),
    ]);
    await insertResources([{ resourceId: "vol-free", resourceType: "disk", state: "unattached" }]);
    await createBudget({ name: "Web", scopeType: "team", scopeValue: "web", monthlyLimit: 100, thresholds: [0.8, 1], emails: [] });

    const a = (await getAttention())!;
    expect(a).not.toBeNull();
    expect(a.dataThrough.toISOString().slice(0, 10)).toBe("2026-11-30");
    expect(a.spikes).toHaveLength(0); // flat series → no spikes
    expect(a.untagged).toBe(750);
    expect(a.untaggedShare).toBeCloseTo(750 / 4050);
    expect(a.budgets).toHaveLength(1); // only non-"ok" budgets are surfaced
    expect(a.budgets[0].status).not.toBe("ok");
    expect(a.recs).toHaveLength(1);
    expect(a.recs[0].type).toBe("unattached-disk");
    expect(a.savings).toBeGreaterThan(0);
    expect(a.savings).toBe(a.recs.reduce((sum, r) => sum + r.monthlySavings, 0));
    expect(a.emailOn).toBe(true); // RESEND configured and alerts enabled by default
  });
});
