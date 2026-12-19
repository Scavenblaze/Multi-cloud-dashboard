import { afterEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/test/db.test";
import { insertCosts } from "@/test/fixtures.test";
import { collections } from "./mongodb";
import { defaultSettings, getRecipients, getSavedSettings, getSettings, parseEmails, reconvertUsd, saveSettings } from "./settings";

setupTestDb({ resetEach: true });
afterEach(() => vi.unstubAllEnvs());

describe("parseEmails", () => {
  it("splits on commas, semicolons and whitespace and drops anything that isn't an address", () => {
    expect(parseEmails("a@x.io, b@y.io;c@z.io\nd@w.io  not-an-email bad@")).toEqual(["a@x.io", "b@y.io", "c@z.io", "d@w.io"]);
    expect(parseEmails("")).toEqual([]);
    expect(parseEmails(null)).toEqual([]);
    expect(parseEmails(undefined)).toEqual([]);
  });
});

describe("defaultSettings", () => {
  it("has sensible defaults", () => {
    expect(defaultSettings()).toEqual({
      requireLogin: false,
      alertsEnabled: true,
      recipients: [],
      senderName: "Cloud Costs",
      spikeThreshold: 0.4,
      spikeMinDelta: 2000,
      budgetWarnAt: 0.8,
      idleAvgCpu: 5,
      idleMaxCpu: 15,
      oversizedAvgCpu: 20,
      oversizedMaxCpu: 50,
      oversizedMinVcpus: 4,
      usdInrRate: 88,
      defaultDays: 30,
    });
  });
  it("takes starting values from the environment and ignores bad ones", () => {
    vi.stubEnv("ALERT_EMAIL_TO", "ops@acme.io, cfo@acme.io");
    vi.stubEnv("SPIKE_THRESHOLD", "0.25");
    vi.stubEnv("USD_INR_RATE", "90");
    vi.stubEnv("IDLE_AVG_CPU", "nope");
    vi.stubEnv("SPIKE_MIN_DELTA", "");
    const s = defaultSettings();
    expect(s.recipients).toEqual(["ops@acme.io", "cfo@acme.io"]);
    expect(s.spikeThreshold).toBe(0.25);
    expect(s.usdInrRate).toBe(90);
    expect(s.idleAvgCpu).toBe(5);
    expect(s.spikeMinDelta).toBe(2000);
  });
});

describe("saved settings", () => {
  it("start empty, so the defaults apply", async () => {
    expect(await getSavedSettings()).toEqual({});
    expect(await getSettings()).toEqual(defaultSettings());
  });
  it("override the defaults and merge with earlier saves", async () => {
    await saveSettings({ spikeThreshold: 0.5, recipients: ["a@x.io"] });
    await saveSettings({ usdInrRate: 91 });
    expect(await getSavedSettings()).toEqual({ spikeThreshold: 0.5, recipients: ["a@x.io"], usdInrRate: 91 });
    const s = await getSettings();
    expect(s.spikeThreshold).toBe(0.5);
    expect(s.usdInrRate).toBe(91);
    expect(s.idleAvgCpu).toBe(5);
    expect(await getRecipients()).toEqual(["a@x.io"]);
  });
  it("can reset individual keys back to their defaults", async () => {
    await saveSettings({ spikeThreshold: 0.5, usdInrRate: 91 });
    expect(await saveSettings({}, ["spikeThreshold"])).toEqual({ usdInrRate: 91 });
    expect((await getSettings()).spikeThreshold).toBe(0.4);
  });
  it("record when they were saved", async () => {
    await saveSettings({ defaultDays: 7 });
    const { meta } = await collections();
    expect((await meta.findOne({ _id: "settings" }))?.at).toBeInstanceOf(Date);
  });
  it("use only the defaults when no database is configured", async () => {
    await saveSettings({ spikeThreshold: 0.9 });
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      expect((await getSettings()).spikeThreshold).toBe(0.4);
    } finally {
      process.env.MONGODB_URI = saved;
    }
  });
});

describe("reconvertUsd", () => {
  it("re-prices only USD-sourced records at the new rate", async () => {
    await insertCosts([
      { date: "2026-11-01", cost: 880, listCost: 1760, sourceCurrency: "USD", fxRate: 88 },
      { date: "2026-11-01", cost: 500, listCost: 500 },
      { date: "2026-11-02", cost: 900, sourceCurrency: "USD", fxRate: 90 },
    ]);
    expect(await reconvertUsd(90)).toBe(1);
    const { costs } = await collections();
    const rows = await costs.find({}, { sort: { _id: 1 } }).toArray();
    expect(rows.map((r) => [r.cost, r.listCost, r.fxRate])).toEqual([
      [900, 1800, 90],
      [500, 500, undefined],
      [900, 900, 90],
    ]);
  });
});
