import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionFor, setupApi } from "@/test/api.test";
import { loadSampleData } from "@/lib/demo";
import { collections } from "@/lib/mongodb";
import { saveSettings } from "@/lib/settings";
import { createBudget } from "@/lib/budgets";
import { decodeDates } from "@/lib/wire";

const { api } = setupApi();
afterEach(() => vi.restoreAllMocks());

const PAGES = ["/api/overview", "/api/explore", "/api/spikes", "/api/recommendations", "/api/budgets"];
/** The response body with dates revived, as the React client sees it. */
const get = async (path: string, cookie = "") => {
  const res = await api().get(path).set("Cookie", cookie);
  expect(res.status, path).toBe(200);
  return JSON.parse(res.text, decodeDates);
};

describe("before there's anything to show", () => {
  it("asks for a database when none is configured", async () => {
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      for (const path of [...PAGES, "/api/imports", "/api/settings"]) expect(await get(path), path).toEqual({ guard: "setup" });
    } finally {
      process.env.MONGODB_URI = saved;
    }
  });

  it("offers the sample data to admins only when there's no billing data", async () => {
    const admin = await sessionFor("admin");
    const user = await sessionFor("user");
    for (const path of PAGES) {
      expect(await get(path, admin.cookie), path).toEqual({ guard: "empty", canLoad: true });
      expect(await get(path, user.cookie), path).toEqual({ guard: "empty", canLoad: false });
      expect(await get(path), path).toEqual({ guard: "empty", canLoad: false });
    }
  });

  it("shows the empty state if the data vanishes mid-request", async () => {
    await loadSampleData();
    const queries = await import("@/lib/queries");
    vi.spyOn(queries, "getOverview").mockResolvedValueOnce(null);
    expect(await get("/api/overview")).toEqual({ guard: "empty", canLoad: false });
    vi.spyOn(queries, "getBreakdown").mockResolvedValueOnce(null);
    expect(await get("/api/explore")).toEqual({ guard: "empty", canLoad: false });
    // the guard sees data, the page's own lookup a moment later doesn't
    vi.spyOn(queries, "getBounds").mockResolvedValueOnce({ min: new Date("2026-09-01"), max: new Date("2026-11-29") }).mockResolvedValueOnce(null);
    expect(await get("/api/spikes")).toEqual({ guard: "empty", canLoad: false });
  });
});

describe("with the sample data", () => {
  beforeEach(() => loadSampleData());

  it("overview: filters from the query string, with the saved default period", async () => {
    const all = await get("/api/overview");
    expect(all.filters).toEqual({ days: 30, provider: null });
    expect(all.overview.from).toBeInstanceOf(Date);
    expect(all.overview.daily).toHaveLength(30);
    expect(all.mtd).toMatchObject({ mtd: expect.any(Number), forecast: expect.any(Number) });
    expect(all.attention.spikes.length).toBeLessThanOrEqual(4);
    expect(all.attention.spikes[0]?.day ?? new Date()).toBeInstanceOf(Date);
    expect(all.attention.topRec).toMatchObject({ name: expect.any(String), label: expect.any(String) });
    expect(all.attention.recCount).toBeGreaterThan(0);

    await saveSettings({ defaultDays: 60 });
    expect((await get("/api/overview")).filters.days).toBe(60);
    const aws = await get("/api/overview?provider=aws&days=7");
    expect(aws.filters).toEqual({ days: 7, provider: "aws" });
    expect(aws.defaultDays).toBe(60);
    expect((await get("/api/overview?provider=oracle&days=45")).filters).toEqual({ days: 60, provider: null });
  });

  it("explore: groups by the asked dimension, or by service", async () => {
    const team = await get("/api/explore?by=team&days=7");
    expect(team.dim).toBe("team");
    expect(team.dimensions.map((d: { key: string }) => d.key)).toEqual(["provider", "service", "team", "category", "account", "region"]);
    expect(team.dimensions[2]).toEqual({ key: "team", label: "Team tag" });
    expect(team.breakdown.rows[0].spark).toHaveLength(7);
    expect((await get("/api/explore?by=constructor")).dim).toBe("service");
  });

  it("spikes: 90 days and all clouds unless asked, with the likely cause", async () => {
    const total = await get("/api/spikes");
    expect(total).toMatchObject({ days: 90, scope: "total", key: "all", keys: ["all"] });
    expect(total.series).toHaveLength(90);
    expect(total.spikes.length).toBeGreaterThan(0);
    for (const s of total.spikes) {
      expect(s.day).toBeInstanceOf(Date);
      if (s.scope === "service") expect(s.cause).toBeNull();
    }
    expect(total.spikes.some((s: { cause: unknown }) => s.cause !== null)).toBe(true);

    const team = await get("/api/spikes?scope=team&days=30");
    expect(team.days).toBe(30);
    expect(team.key).toBe(team.keys[0]);
    const chosen = team.keys.at(-1);
    expect((await get(`/api/spikes?scope=team&key=${encodeURIComponent(chosen)}`)).key).toBe(chosen);
    expect((await get("/api/spikes?scope=team&key=nobody")).key).toBe(team.keys[0]);
    expect((await get("/api/spikes?scope=oops")).scope).toBe("total");
  });

  it("recommendations: items, inventory and the rules behind them", async () => {
    await saveSettings({ idleAvgCpu: 3 });
    const recs = await get("/api/recommendations");
    expect(recs.items.length).toBeGreaterThan(0);
    expect(recs.inventoryCount).toBeGreaterThan(0);
    expect(recs.rules).toEqual({ idleAvgCpu: 3, idleMaxCpu: 15, oversizedAvgCpu: 20, oversizedMaxCpu: 50 });
  });

  it("budgets: alert addresses for admins only", async () => {
    await saveSettings({ recipients: ["ops@x.io", "cfo@x.io"] });
    await createBudget({ _id: "own", name: "Own list", scopeType: "total", scopeValue: null, monthlyLimit: 1, thresholds: [1], emails: ["lead@x.io"] });
    const { alerts } = await collections();
    await alerts.insertMany([
      { _id: "a1", kind: "spike", subject: "S", detail: "D", recipients: ["ops@x.io"], status: "sent", error: null, createdAt: new Date() },
      { _id: "a2", kind: "budget", subject: "B", detail: "D", recipients: ["ops@x.io"], status: "failed", error: "Resend 422: bad", createdAt: new Date() },
    ]);
    const admin = await sessionFor("admin");
    const user = await sessionFor("user");

    const forAdmin = await get("/api/budgets", admin.cookie);
    expect(forAdmin.isAdmin).toBe(true);
    expect(forAdmin.teams.length).toBeGreaterThan(0);
    expect(forAdmin.teams).not.toContain("untagged");
    expect(forAdmin.budgets.find((b: { id: string }) => b.id === "own").alertsTo).toBe("Alerts to lead@x.io");
    expect(forAdmin.budgets.find((b: { id: string }) => b.id !== "own").alertsTo).toBe("Alerts to ops@x.io, cfo@x.io");
    expect(forAdmin.history.map((a: { note: string }) => a.note)).toEqual(["ops@x.io", "Resend 422: bad"]);

    for (const cookie of [user.cookie, ""]) {
      const body = await get("/api/budgets", cookie);
      expect(body.isAdmin).toBe(false);
      expect(body.teams).toEqual([]);
      expect(body.budgets.find((b: { id: string }) => b.id === "own").alertsTo).toBe("Alerts to 1 person");
      expect(body.budgets.find((b: { id: string }) => b.id !== "own").alertsTo).toBe("Alerts to 2 people");
      expect(body.history.map((a: { note: string | null }) => a.note)).toEqual(["1 person", null]);
      expect(JSON.stringify(body)).not.toMatch(/@x\.io|Resend 422/);
    }
    await saveSettings({ recipients: [] });
    expect((await get("/api/budgets")).budgets.find((b: { id: string }) => b.id !== "own").alertsTo).toBe("No alert recipients");
  });

  it("imports: the import history and what you're allowed to do", async () => {
    const out = await get("/api/imports");
    expect(out).toMatchObject({ signedIn: false, isAdmin: false });
    expect(out.imports).toHaveLength(4);
    expect(Object.keys(out.imports[0]).sort()).toEqual(["createdAt", "filename", "id", "inserted", "kind", "maxDate", "minDate", "rows", "updated"]);
    expect(out.imports[0].createdAt).toBeInstanceOf(Date);
    expect(await get("/api/imports", (await sessionFor("user")).cookie)).toMatchObject({ signedIn: true, isAdmin: false });
    expect(await get("/api/imports", (await sessionFor("admin")).cookie)).toMatchObject({ signedIn: true, isAdmin: true });
  });
});

describe("GET /api/settings", () => {
  it("shows admins everything, with the accounts and who owns the app", async () => {
    const owner = await sessionFor("admin", { firstAdmin: true });
    await sessionFor("user", { email: "viewer@example.com" });
    await saveSettings({ recipients: ["ops@x.io"], spikeThreshold: 0.5 });
    const s = await get("/api/settings", owner.cookie);
    expect(s).toMatchObject({ isAdmin: true, viewerIsOwner: true, recipientCount: 1, me: { email: owner.email, role: "admin" } });
    expect(s.settings.recipients).toEqual(["ops@x.io"]);
    expect(s.customized.sort()).toEqual(["recipients", "spikeThreshold"]);
    expect(s.defaults.spikeThreshold).toBe(0.4);
    expect(s.accounts.map((a: { email: string; isOwner: boolean; isYou: boolean }) => [a.email, a.isOwner, a.isYou])).toEqual([
      [owner.email, true, true],
      ["viewer@example.com", false, false],
    ]);
    expect(s.accounts[1].lastLogin).toBe("never signed in");
    expect(s.email).toEqual({ configured: false, sender: "onboarding@resend.dev", sharedSender: true });
    expect(s.connections).toMatchObject({ records: 0, bounds: null, lastRun: null, lastDaily: null, cronSecret: false, authSecret: true });
  });

  it("hides recipients and accounts from everyone else", async () => {
    await sessionFor("admin", { firstAdmin: true });
    await saveSettings({ recipients: ["ops@x.io", "cfo@x.io"] });
    const user = await sessionFor("user");
    for (const cookie of [user.cookie, ""]) {
      const s = await get("/api/settings", cookie);
      expect(s).toMatchObject({ isAdmin: false, viewerIsOwner: false, recipientCount: 2, accounts: [] });
      expect(s.settings.recipients).toEqual([]);
      expect(JSON.stringify(s)).not.toContain("@x.io");
    }
    expect((await get("/api/settings", user.cookie)).me.email).toBe(user.email);
    expect((await get("/api/settings")).me).toBeNull();
  });

  it("reports the last run with its count only, and the last daily update", async () => {
    const admin = await sessionFor("admin");
    await loadSampleData();
    await api().post("/api/alerts/run").set("Cookie", admin.cookie);
    const { connections } = await get("/api/settings", admin.cookie);
    expect(connections.records).toBeGreaterThan(0);
    expect(connections.bounds.max).toBeInstanceOf(Date);
    expect(Object.keys(connections.lastRun).sort()).toEqual(["at", "newAlerts"]);
    expect(connections.lastRun.at).toBeInstanceOf(Date);
  });
});
