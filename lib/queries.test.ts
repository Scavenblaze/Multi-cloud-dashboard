import { beforeAll, describe, expect, it } from "vitest";
import { clearDb, setupTestDb } from "@/test/db.test";
import { dailySeries, day, insertCosts } from "@/test/fixtures.test";
import { DIMENSIONS, getBounds, getBreakdown, getMonthToDate, getOverview, parseFilters, type Dimension } from "./queries";

setupTestDb();

describe("parseFilters", () => {
  it("accepts the listed periods and known providers", () => {
    expect(parseFilters({ days: "7", provider: "gcp" })).toEqual({ days: 7, provider: "gcp" });
    expect(parseFilters({ days: "90" })).toEqual({ days: 90, provider: null });
  });
  it("falls back to the default period and all providers for anything else", () => {
    expect(parseFilters({ days: "45", provider: "oracle" })).toEqual({ days: 30, provider: null });
    expect(parseFilters({}, 60)).toEqual({ days: 60, provider: null });
    expect(parseFilters({ days: ["7", "30"], provider: ["aws"] }, 90)).toEqual({ days: 90, provider: null });
  });
});

describe("with no data", () => {
  beforeAll(clearDb);
  it("returns nothing", async () => {
    expect(await getBounds()).toBeNull();
    expect(await getOverview({ days: 7, provider: null })).toBeNull();
    expect(await getBreakdown("team", { days: 7, provider: null })).toBeNull();
    expect(await getMonthToDate()).toBeNull();
  });
});

// 1-14 Nov: AWS EC2 (team web) ₹100/day, Azure storage (untagged) ₹20/day, and GCP BigQuery (team data) ₹50/day from 8 Nov.
describe("with two weeks of data", () => {
  beforeAll(async () => {
    await clearDb();
    await insertCosts([
      ...dailySeries("2026-11-01", 14, () => 100, { provider: "aws", service: "EC2", category: "compute", team: "web" }),
      ...dailySeries("2026-11-01", 14, () => 20, { provider: "azure", service: "Storage", category: "storage", team: "untagged", region: "eastus", accountId: "sub-1" }),
      ...dailySeries("2026-11-08", 7, () => 50, { provider: "gcp", service: "BigQuery", category: "analytics", team: "data", region: "us-central1", accountId: "proj-1", accountName: "Data Project" }),
    ]);
  });

  it("finds the first and last billed day", async () => {
    expect(await getBounds()).toEqual({ min: day("2026-11-01"), max: day("2026-11-14") });
  });

  describe("getOverview for the last 7 days", () => {
    it("totals the period and the one before it", async () => {
      const o = (await getOverview({ days: 7, provider: null }))!;
      expect(o.from).toEqual(day("2026-11-08"));
      expect(o.to).toEqual(day("2026-11-14"));
      expect(o.total).toBe(1190);
      expect(o.previous).toBe(840);
      expect(o.untagged).toBe(140);
    });
    it("splits cost by provider, day, service, team and category", async () => {
      const o = (await getOverview({ days: 7, provider: null }))!;
      expect(o.byProvider).toEqual([
        { provider: "aws", cost: 700 },
        { provider: "gcp", cost: 350 },
        { provider: "azure", cost: 140 },
      ]);
      expect(o.daily).toHaveLength(7);
      expect(o.daily[0]).toEqual({ day: "2026-11-08", total: 170, aws: 100, gcp: 50, azure: 20 });
      expect(o.byService.map((s) => [s.provider, s.service, s.cost, s.category])).toEqual([
        ["aws", "EC2", 700, "compute"],
        ["gcp", "BigQuery", 350, "analytics"],
        ["azure", "Storage", 140, "storage"],
      ]);
      expect(o.byTeam).toEqual([
        { team: "web", total: 700, aws: 700, gcp: 0, azure: 0, previous: 700 },
        { team: "data", total: 350, aws: 0, gcp: 350, azure: 0, previous: 0 },
        { team: "untagged", total: 140, aws: 0, gcp: 0, azure: 140, previous: 140 },
      ]);
      expect(o.byCategory).toEqual([
        { category: "compute", cost: 700 },
        { category: "analytics", cost: 350 },
        { category: "storage", cost: 140 },
      ]);
    });
    it("filters to one provider", async () => {
      const o = (await getOverview({ days: 7, provider: "gcp" }))!;
      expect(o.total).toBe(350);
      expect(o.previous).toBe(0);
      expect(o.byProvider).toEqual([
        { provider: "aws", cost: 0 },
        { provider: "gcp", cost: 350 },
        { provider: "azure", cost: 0 },
      ]);
      expect(o.byTeam.map((t) => t.team)).toEqual(["data"]);
    });
  });

  it("fills days with no spend for a provider with zero", async () => {
    const o = (await getOverview({ days: 14, provider: null }))!;
    expect(o.daily).toHaveLength(14);
    expect(o.daily[0]).toEqual({ day: "2026-11-01", total: 120, aws: 100, gcp: 0, azure: 20 });
  });

  it("has no previous-period figures when the data doesn't reach back that far", async () => {
    const o = (await getOverview({ days: 30, provider: null }))!;
    expect(o.total).toBe(2030);
    expect(o.previous).toBeNull();
    expect(o.byTeam.every((t) => t.previous === null)).toBe(true);
  });

  describe("getBreakdown", () => {
    it("groups by team with share, daily average, week-on-week change and a sparkline", async () => {
      const b = (await getBreakdown("team", { days: 7, provider: null }))!;
      expect(b.total).toBe(1190);
      const web = b.rows.find((r) => r.key === "web")!;
      expect(web).toMatchObject({ cost: 700, dailyAvg: 100, wow: 0 });
      expect(web.share).toBeCloseTo(700 / 1190);
      expect(web.spark).toEqual([100, 100, 100, 100, 100, 100, 100]);
      expect(b.rows.find((r) => r.key === "data")?.wow).toBeNull();
      expect(b.rows.map((r) => r.key)).toEqual(["web", "data", "untagged"]);
    });

    it.each<[Dimension, string[]]>([
      ["provider", ["aws", "gcp", "azure"]],
      ["service", ["aws · EC2", "gcp · BigQuery", "azure · Storage"]],
      ["category", ["compute", "analytics", "storage"]],
      ["account", ["aws · acct-1", "gcp · Data Project", "azure · sub-1"]],
      ["region", ["aws · us-east-1", "gcp · us-central1", "azure · eastus"]],
    ])("groups by %s", async (dim, keys) => {
      expect(DIMENSIONS[dim].label).toBeTruthy();
      const b = (await getBreakdown(dim, { days: 7, provider: null }))!;
      expect(b.rows.map((r) => r.key)).toEqual(keys);
    });

    it("over a range longer than the data, pads the sparkline with zero days and still compares the last two weeks", async () => {
      const b = (await getBreakdown("team", { days: 30, provider: null }))!;
      expect(b.from).toEqual(day("2026-10-16"));
      const web = b.rows.find((r) => r.key === "web")!;
      expect(web).toMatchObject({ cost: 1400, wow: 0 });
      expect(web.dailyAvg).toBeCloseTo(1400 / 30);
      expect(web.spark).toEqual([...Array(16).fill(0), ...Array(14).fill(100)]);
      expect(b.rows.find((r) => r.key === "data")?.spark.slice(-8)).toEqual([0, 50, 50, 50, 50, 50, 50, 50]);
    });

    it("filters to one provider and drops keys with no spend in the period", async () => {
      const b = (await getBreakdown("team", { days: 7, provider: "azure" }))!;
      expect(b.rows.map((r) => [r.key, r.cost])).toEqual([["untagged", 140]]);
    });
  });

  describe("getMonthToDate", () => {
    it("sums the month so far and forecasts from the last 7 days", async () => {
      expect(await getMonthToDate()).toEqual({
        anchor: day("2026-11-14"),
        monthStart: day("2026-11-01"),
        mtd: 2030,
        forecast: 2030 + 170 * 16,
        elapsed: 14,
        daysInMonth: 30,
      });
    });
    it("can be limited to one provider", async () => {
      const m = (await getMonthToDate("aws"))!;
      expect(m.mtd).toBe(1400);
      expect(m.forecast).toBe(1400 + 100 * 16);
    });
  });
});

describe("byService", () => {
  beforeAll(async () => {
    await clearDb();
    await insertCosts(Array.from({ length: 14 }, (_, i) => ({ date: "2026-11-01", cost: 100 + i, service: `svc-${i}` })));
  });
  it("keeps the 12 most expensive services", async () => {
    const o = (await getOverview({ days: 7, provider: null }))!;
    expect(o.byService).toHaveLength(12);
    expect(o.byService[0].service).toBe("svc-13");
  });
});

// ₹70/day 27-30 Nov, then ₹100/day 1-3 Dec: early in a month the 7-day run rate reaches back into the last one.
describe("early in a month", () => {
  beforeAll(async () => {
    await clearDb();
    await insertCosts(dailySeries("2026-11-27", 7, (i) => (i < 4 ? 70 : 100)));
  });
  it("counts only this month as spent but forecasts from the last 7 days", async () => {
    const m = (await getMonthToDate())!;
    expect(m).toMatchObject({ monthStart: day("2026-12-01"), mtd: 300, elapsed: 3, daysInMonth: 31 });
    expect(m.forecast).toBeCloseTo(300 + ((4 * 70 + 3 * 100) / 7) * 28);
  });
});
