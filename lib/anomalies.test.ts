import { beforeAll, describe, expect, it } from "vitest";
import { clearDb, setupTestDb } from "@/test/db.test";
import { dailySeries, day, insertCosts } from "@/test/fixtures.test";
import { detectSpikes, getScopeKeys, getScopeSeries, getSpikeDrivers } from "./anomalies";
import { SCOPE_LABEL } from "./labels";
import { saveSettings } from "./settings";

setupTestDb();

const team = (name: string) => ({ provider: "aws" as const, team: name, service: name });
const spikeOn11 = (base: number, peak: number) => (i: number) => (i === 10 ? peak : base);

// 1-14 Nov, one AWS service per team. Day index 10 is 11 Nov.
async function seed() {
  await clearDb();
  await insertCosts([
    ...dailySeries("2026-11-01", 14, () => 10_000, team("steady")),
    ...dailySeries("2026-11-01", 14, spikeOn11(10_000, 15_000), team("spiky")),
    ...dailySeries("2026-11-01", 14, spikeOn11(100, 1_000), team("small")),
    ...dailySeries("2026-11-01", 14, spikeOn11(10_000, 14_000), team("border")),
    ...dailySeries("2026-11-09", 6, (i) => (i === 2 ? 20_000 : 10_000), team("young")),
  ]);
  await saveSettings({}, ["spikeThreshold", "spikeMinDelta"]);
}

const window = { from: day("2026-11-08"), to: day("2026-11-14") };
const label = (s: { scope: string; key: string }) => `${s.scope}:${s.key}`;

describe("detectSpikes", () => {
  beforeAll(seed);

  it("flags days more than 40% and at least ₹2,000 above the 7 days before them, in every scope", async () => {
    const spikes = await detectSpikes(window);
    expect(spikes.map(label).sort()).toEqual(["provider:aws", "service:aws · spiky", "team:spiky", "total:all"]);
    expect(spikes.every((s) => s.day.getTime() === day("2026-11-11").getTime())).toBe(true);
  });

  it("doesn't let the spike inflate its own baseline", async () => {
    const [s] = await detectSpikes({ ...window, scopes: ["team"] });
    expect(s).toEqual({ scope: "team", key: "spiky", day: day("2026-11-11"), cost: 15_000, avg7: 10_000, pctAbove: 0.5, delta: 5_000 });
  });

  it("ignores small jumps, a 40% jump, and keys with under 5 days of history", async () => {
    const keys = (await detectSpikes({ ...window, scopes: ["team"] })).map((s) => s.key);
    expect(keys).not.toContain("small");
    expect(keys).not.toContain("border");
    expect(keys).not.toContain("young");
    expect(keys).not.toContain("steady");
  });

  it("only reports spikes inside the window, newest first", async () => {
    expect(await detectSpikes({ from: day("2026-11-12"), to: day("2026-11-14") })).toEqual([]);
    const all = await detectSpikes({ ...window, scopes: ["total", "team"] });
    for (let i = 1; i < all.length; i++) expect(all[i - 1].day.getTime()).toBeGreaterThanOrEqual(all[i].day.getTime());
  });

  it("needs strictly more than the threshold, but an increase equal to the minimum is enough", async () => {
    await saveSettings({ spikeThreshold: 0.5 });
    expect((await detectSpikes({ ...window, scopes: ["team"] })).map((s) => s.key)).toEqual([]);
    await saveSettings({ spikeThreshold: 0.4, spikeMinDelta: 5000 });
    expect((await detectSpikes({ ...window, scopes: ["team"] })).map((s) => s.key)).toEqual(["spiky"]);
    await saveSettings({}, ["spikeThreshold", "spikeMinDelta"]);
  });

  it("uses the thresholds saved in Settings", async () => {
    await saveSettings({ spikeThreshold: 0.3, spikeMinDelta: 500 });
    const keys = (await detectSpikes({ ...window, scopes: ["team"] })).map((s) => s.key).sort();
    expect(keys).toEqual(["border", "small", "spiky"]);
    await saveSettings({ spikeThreshold: 0.6, spikeMinDelta: 2000 });
    expect((await detectSpikes({ ...window, scopes: ["team"] })).map((s) => s.key)).toEqual([]);
    await saveSettings({}, ["spikeThreshold", "spikeMinDelta"]);
  });
});

describe("getSpikeDrivers", () => {
  beforeAll(seed);

  it("lists the services that rose most over their own baseline that day", async () => {
    const drivers = await getSpikeDrivers([day("2026-11-11")]);
    expect(drivers.get("2026-11-11")?.map((d) => [d.key, d.delta])).toEqual([
      ["aws · young", 10_000],
      ["aws · spiky", 5_000],
      ["aws · border", 4_000],
    ]);
    expect((await getSpikeDrivers([day("2026-11-11")], 1)).get("2026-11-11")).toHaveLength(1);
  });

  it("returns nothing for no days", async () => {
    expect((await getSpikeDrivers([])).size).toBe(0);
  });
});

describe("getScopeSeries", () => {
  beforeAll(seed);

  it("gives each day's cost, baseline, threshold line and spike flag", async () => {
    const series = await getScopeSeries("team", "spiky", 7);
    expect(series.map((p) => p.day)).toEqual(["2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14"]);
    expect(series[3]).toEqual({ day: "2026-11-11", cost: 15_000, avg7: 10_000, threshold: 14_000, spike: true });
    expect(series.filter((p) => p.spike)).toHaveLength(1);
  });

  it("has no baseline until there are 5 days of history", async () => {
    const series = await getScopeSeries("team", "young", 7);
    expect(series[0]).toEqual({ day: "2026-11-08", cost: 0, avg7: null, threshold: null, spike: false });
    expect(series.slice(1, 6).every((p) => p.avg7 === null)).toBe(true);
    expect(series[6].avg7).toBe(12_000);
  });

  it("uses the whole account for the total scope", async () => {
    const series = await getScopeSeries("total", "ignored", 7);
    expect(series[3].spike).toBe(true);
    expect(series[0].cost).toBe(30_100);
  });
});

describe("getScopeKeys", () => {
  beforeAll(seed);

  it("lists keys by total cost", async () => {
    expect(await getScopeKeys("total")).toEqual(["all"]);
    expect(await getScopeKeys("provider")).toEqual(["aws"]);
    expect((await getScopeKeys("team")).at(-1)).toBe("small");
    expect(await getScopeKeys("service")).toContain("aws · spiky");
    expect(SCOPE_LABEL.service).toBe("Service");
  });
});

describe("with no data", () => {
  beforeAll(clearDb);
  it("has no series", async () => {
    expect(await getScopeSeries("total", "all", 7)).toEqual([]);
    expect(await detectSpikes(window)).toEqual([]);
  });
});
