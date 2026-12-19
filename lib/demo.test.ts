import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { clearDb, setupTestDb } from "@/test/db.test";
import { getAttention } from "./attention";
import { createUser } from "./auth";
import { detectSpikes } from "./anomalies";
import { evaluateBudgets } from "./budgets";
import { clearAllData, loadSampleData } from "./demo";
import { collections } from "./mongodb";
import { getBounds } from "./queries";
import { getRecommendations } from "./recommendations";
import { getSettings, saveSettings } from "./settings";

setupTestDb();
afterEach(() => vi.unstubAllEnvs());

describe("loadSampleData", () => {
  beforeAll(async () => {
    await clearDb();
    await loadSampleData();
  });

  it("imports all four sample files", async () => {
    const { imports, costs, resources } = await collections();
    expect((await imports.find().toArray()).map((i) => i.kind).sort()).toEqual(["aws", "azure", "gcp", "inventory"]);
    expect(await costs.countDocuments()).toBeGreaterThan(1000);
    expect(await resources.countDocuments()).toBe(42);
  });

  it("plants 3 idle VMs, 3 oversized instances and 4 unattached disks", async () => {
    const { items } = await getRecommendations();
    const count = (t: string) => items.filter((r) => r.type === t).length;
    expect([count("idle-vm"), count("oversized"), count("unattached-disk")]).toEqual([3, 3, 4]);
    expect(items.every((r) => r.monthlySavings > 0)).toBe(true);
  });

  it("plants a company-wide spike", async () => {
    const bounds = (await getBounds())!;
    const spikes = await detectSpikes({ from: bounds.min, to: bounds.max, scopes: ["total"] });
    expect(spikes.length).toBeGreaterThanOrEqual(1);
  });

  it("seeds five budgets sized against the run rate, some healthy and some not", async () => {
    const { evaluations } = await evaluateBudgets();
    expect(evaluations.map((e) => e.budget._id).sort()).toEqual(["sample-aws", "sample-azure", "sample-data-eng", "sample-gcp", "sample-total"]);
    expect(evaluations.every((e) => e.budget.monthlyLimit >= 10_000 && e.budget.monthlyLimit % 10_000 === 0)).toBe(true);
    expect(evaluations.some((e) => e.status === "ok")).toBe(true);
    expect(evaluations.some((e) => e.status !== "ok")).toBe(true);
    const warnAt = (await getSettings()).budgetWarnAt;
    expect(evaluations[0].budget.thresholds).toEqual([warnAt, 1]);
  });

  it("replaces earlier data when loaded again", async () => {
    const { costs, imports } = await collections();
    const before = await costs.countDocuments();
    await loadSampleData();
    expect(await costs.countDocuments()).toBe(before);
    expect(await imports.countDocuments()).toBe(4);
  });
});

describe("getAttention", () => {
  beforeAll(async () => {
    await clearDb();
    await loadSampleData();
  });

  it("summarises what needs looking at", async () => {
    const a = (await getAttention())!;
    const bounds = (await getBounds())!;
    expect(a.dataThrough).toEqual(bounds.max);
    expect(a.recs).toHaveLength(10);
    expect(a.savings).toBeCloseTo(a.recs.reduce((s, r) => s + r.monthlySavings, 0));
    expect(a.budgets.every((b) => b.status !== "ok")).toBe(true);
    expect(a.budgets.length).toBeGreaterThan(0);
    expect(a.untaggedShare).toBeGreaterThan(0);
    expect(a.untaggedShare).toBeLessThan(1);
    expect(a.untagged).toBeGreaterThan(0);
    expect(a.spikes.every((s) => s.scope !== "service")).toBe(true);
  });

  it("says email is on only with a Resend key and alerts enabled", async () => {
    expect((await getAttention())!.emailOn).toBe(false);
    vi.stubEnv("RESEND_API_KEY", "re_test");
    expect((await getAttention())!.emailOn).toBe(true);
    await saveSettings({ alertsEnabled: false });
    expect((await getAttention())!.emailOn).toBe(false);
    await saveSettings({}, ["alertsEnabled"]);
  });

  it("has nothing to say without data", async () => {
    await clearAllData();
    expect(await getAttention()).toBeNull();
  });
});

describe("clearAllData", () => {
  it("deletes billing data, imports, alerts and budgets but keeps accounts and settings", async () => {
    await clearDb();
    await loadSampleData();
    await createUser({ email: "root@example.com", name: "Root", role: "admin", password: "root-password-1" });
    await saveSettings({ spikeThreshold: 0.5 });
    const { alerts } = await collections();
    await alerts.insertOne({ _id: "a", kind: "spike", subject: "", detail: "", recipients: [], status: "sent", error: null, createdAt: new Date() });

    await clearAllData();
    const c = await collections();
    for (const col of [c.costs, c.resources, c.imports, c.alerts, c.budgets]) expect(await col.countDocuments()).toBe(0);
    expect(await c.users.countDocuments()).toBe(1);
    expect((await getSettings()).spikeThreshold).toBe(0.5);
  });
});
