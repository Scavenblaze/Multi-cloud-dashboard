import { beforeEach, describe, expect, it } from "vitest";
import { clearDb, setupTestDb } from "@/test/db.test";
import { dailySeries, day, insertCosts } from "@/test/fixtures.test";
import { createBudget, deleteBudget, evaluateBudgets, scopeLabel } from "./budgets";
import { collections } from "./mongodb";
import { saveSettings } from "./settings";

setupTestDb();

const budget = (name: string, scopeType: "total" | "provider" | "team", scopeValue: string | null, monthlyLimit: number) =>
  createBudget({ name, scopeType, scopeValue, monthlyLimit, thresholds: [0.8, 1], emails: [] });

// 1-14 Nov (16 days left): AWS team web ₹100/day, GCP team data ₹50/day, plus a one-off ₹1,000 for team batch on 1 Nov.
async function seed() {
  await clearDb();
  await insertCosts([
    ...dailySeries("2026-11-01", 14, () => 100, { provider: "aws", team: "web" }),
    ...dailySeries("2026-11-01", 14, () => 50, { provider: "gcp", team: "data" }),
    { date: "2026-11-01", cost: 1000, provider: "azure", team: "batch" },
  ]);
}

describe("scopeLabel", () => {
  it("names each scope", () => {
    expect(scopeLabel({ scopeType: "total", scopeValue: null })).toBe("All clouds");
    expect(scopeLabel({ scopeType: "provider", scopeValue: "gcp" })).toBe("Google Cloud");
    expect(scopeLabel({ scopeType: "provider", scopeValue: "oracle" })).toBe("oracle");
    expect(scopeLabel({ scopeType: "team", scopeValue: "web" })).toBe("Team: web");
    expect(scopeLabel({ scopeType: "provider", scopeValue: null })).toBe("");
  });
});

describe("evaluateBudgets", () => {
  beforeEach(seed);

  it("has nothing to evaluate without budgets or data", async () => {
    expect(await evaluateBudgets()).toEqual({ evaluations: [], anchor: day("2026-11-14") });
    await clearDb();
    await budget("All", "total", null, 1000);
    expect(await evaluateBudgets()).toEqual({ evaluations: [], anchor: null });
  });

  it("forecasts month-to-date plus the last 7 days' daily rate for the rest of the month", async () => {
    await budget("Company", "total", null, 10_000);
    const [e] = (await evaluateBudgets()).evaluations;
    expect(e).toMatchObject({ scopeLabel: "All clouds", mtd: 3100, forecast: 3100 + 150 * 16, status: "ok", crossed: [], month: "2026-11" });
    expect(e.pctUsed).toBeCloseTo(0.31);
    expect(e.pctForecast).toBeCloseTo(0.55);
  });

  it("early in a month, counts only this month as spent but the last 7 days for the run rate", async () => {
    await clearDb();
    // ₹70/day 27-30 Nov, then ₹100/day 1-3 Dec (anchor 3 Dec, 28 days left in December).
    await insertCosts(dailySeries("2026-11-27", 7, (i) => (i < 4 ? 70 : 100)));
    await budget("Company", "total", null, 10_000);
    const [e] = (await evaluateBudgets()).evaluations;
    expect(e.month).toBe("2026-12");
    expect(e.mtd).toBe(300);
    expect(e.forecast).toBeCloseTo(300 + ((4 * 70 + 3 * 100) / 7) * 28);
  });

  it("is over once month-to-date reaches the limit", async () => {
    await budget("AWS", "provider", "aws", 1000);
    const [e] = (await evaluateBudgets()).evaluations;
    expect(e).toMatchObject({ mtd: 1400, status: "over", crossed: [0.8, 1] });
  });

  it("is at risk when the forecast goes over", async () => {
    await budget("GCP", "provider", "gcp", 1000);
    const [e] = (await evaluateBudgets()).evaluations;
    expect(e).toMatchObject({ mtd: 700, forecast: 1500, status: "at-risk", crossed: [] });
  });

  it("is at risk when a warning threshold is crossed even if the forecast is fine", async () => {
    await budget("Batch", "team", "batch", 1200);
    const [e] = (await evaluateBudgets()).evaluations;
    expect(e).toMatchObject({ scopeLabel: "Team: batch", mtd: 1000, forecast: 1000, status: "at-risk", crossed: [0.8] });
  });

  it("scopes by team", async () => {
    await budget("Web", "team", "web", 100_000);
    const [e] = (await evaluateBudgets()).evaluations;
    expect(e).toMatchObject({ mtd: 1400, forecast: 3000, status: "ok" });
  });

  it("uses the early-warning level saved in Settings", async () => {
    await saveSettings({ budgetWarnAt: 0.5 });
    await budget("GCP", "provider", "gcp", 1000);
    expect((await evaluateBudgets()).evaluations[0].crossed).toEqual([0.5]);
    await saveSettings({}, ["budgetWarnAt"]);
  });

  it("keeps budgets in the order they were created", async () => {
    await budget("First", "total", null, 1);
    await new Promise((r) => setTimeout(r, 5));
    await budget("Second", "total", null, 1);
    expect((await evaluateBudgets()).evaluations.map((e) => e.budget.name)).toEqual(["First", "Second"]);
  });
});

describe("createBudget and deleteBudget", () => {
  beforeEach(seed);

  it("creates with a generated id, replaces by id and deletes", async () => {
    const b = await budget("Company", "total", null, 5000);
    expect(b._id).toMatch(/^[0-9a-f-]{36}$/);
    await createBudget({ _id: b._id, name: "Renamed", scopeType: "total", scopeValue: null, monthlyLimit: 6000, thresholds: [0.8, 1], emails: ["a@x.io"] });
    const { budgets } = await collections();
    expect(await budgets.countDocuments()).toBe(1);
    expect(await budgets.findOne({ _id: b._id })).toMatchObject({ name: "Renamed", monthlyLimit: 6000, emails: ["a@x.io"] });
    await deleteBudget(b._id);
    expect(await budgets.countDocuments()).toBe(0);
  });
});
