import { Collection } from "mongodb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDb, setupTestDb } from "@/test/db.test";
import { dailySeries, insertCosts } from "@/test/fixtures.test";
import { getAlertHistory, getLastAlertRun, getLastDailyUpdate, runAlertChecks } from "./alerts";
import { spikeName } from "./labels";
import { longDate } from "./format";
import { createBudget } from "./budgets";
import { collections } from "./mongodb";
import { saveSettings } from "./settings";

setupTestDb();

let fetchMock: ReturnType<typeof vi.fn>;
const respondWith = (status: number) => {
  fetchMock = vi.fn(async () => new Response(status === 200 ? "{}" : "boom", { status }));
  vi.stubGlobal("fetch", fetchMock);
};
const sentTo = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string) as { to: string[]; subject: string; text: string });

// 1-14 Nov, team spiky ₹10,000/day jumping to ₹15,000 on the last day (a spike in every scope).
// Budgets: one on track, one forecast to overrun (own recipients), one already over (default recipients).
async function seed({ spikeDay = 13 } = {}) {
  await clearDb();
  await insertCosts(dailySeries("2026-11-01", 14, (i) => (i === spikeDay ? 15_000 : 10_000), { provider: "aws", team: "spiky", service: "EC2" }));
  await saveSettings({ recipients: ["ops@example.com"] });
  const base = { scopeValue: null, thresholds: [0.8, 1], emails: [] as string[] };
  await createBudget({ ...base, _id: "fine", name: "Fine", scopeType: "total", monthlyLimit: 1_000_000 });
  await createBudget({ ...base, _id: "forecast", name: "Forecast", scopeType: "total", monthlyLimit: 200_000, emails: ["finance@example.com"] });
  await createBudget({ ...base, _id: "over", name: "Over", scopeType: "team", scopeValue: "spiky", monthlyLimit: 100_000 });
}

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  respondWith(200);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("spikeName", () => {
  it("names each scope", () => {
    expect(spikeName({ scope: "total", key: "all" })).toBe("Total cloud spend");
    expect(spikeName({ scope: "provider", key: "gcp" })).toBe("Google Cloud");
    expect(spikeName({ scope: "provider", key: "oracle" })).toBe("oracle");
    expect(spikeName({ scope: "team", key: "web" })).toBe("Team web");
    expect(spikeName({ scope: "service", key: "aws · EC2" })).toBe("AWS · EC2");
  });
});

describe("runAlertChecks", () => {
  it("does nothing without data", async () => {
    await clearDb();
    expect(await runAlertChecks()).toEqual({ checkedThrough: null, spikesFound: 0, newAlerts: 0, emails: [] });
    expect(await getLastAlertRun()).toBeNull();
  });

  it("emails one digest per recipient list and records every alert", async () => {
    await seed();
    const result = await runAlertChecks();
    expect(result).toMatchObject({ checkedThrough: "2026-11-14", spikesFound: 4, newAlerts: 7 });
    expect(result.emails).toEqual(
      expect.arrayContaining([
        { to: ["ops@example.com"], status: "sent", error: null, alerts: 6 },
        { to: ["finance@example.com"], status: "sent", error: null, alerts: 1 },
      ]),
    );
    const mails = sentTo();
    expect(mails).toHaveLength(2);
    const ops = mails.find((m) => m.to[0] === "ops@example.com")!;
    expect(ops.subject).toBe("[Cloud cost alert] 6 new alerts for 14 Nov 2026");
    expect(ops.text).toContain("Team spiky spiked 50% on 14 Nov 2026");
    const finance = mails.find((m) => m.to[0] === "finance@example.com")!;
    expect(finance.subject).toMatch(/^\[Cloud cost alert\] Budget "Forecast" is forecast to overrun/);

    const { alerts } = await collections();
    const ids = (await alerts.find().toArray()).map((a) => a._id).sort();
    expect(ids).toEqual([
      "budget:over:2026-11:0.8",
      "budget:over:2026-11:1",
      "forecast:forecast:2026-11",
      "spike:provider:aws:2026-11-14",
      "spike:service:aws · EC2:2026-11-14",
      "spike:team:spiky:2026-11-14",
      "spike:total:all:2026-11-14",
    ]);
    expect(await alerts.countDocuments({ status: "sent" })).toBe(7);
  });

  it("doesn't send the same alert twice", async () => {
    await seed();
    await runAlertChecks();
    respondWith(200);
    expect(await runAlertChecks()).toMatchObject({ spikesFound: 4, newAlerts: 0, emails: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries alerts whose email failed", async () => {
    await seed();
    respondWith(500);
    const first = await runAlertChecks();
    expect(first.emails.every((e) => e.status === "failed" && e.error === "Resend 500: boom")).toBe(true);
    const { alerts } = await collections();
    expect(await alerts.countDocuments({ status: "failed" })).toBe(7);
    respondWith(200);
    expect((await runAlertChecks()).newAlerts).toBe(7);
    expect(await alerts.countDocuments({ status: "sent" })).toBe(7);
  });

  it("holds alerts while emails are paused, and sends them once resumed", async () => {
    await seed();
    await saveSettings({ alertsEnabled: false });
    const paused = await runAlertChecks();
    expect(paused.emails.every((e) => e.status === "skipped" && e.error === "Email alerts are paused in Settings.")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    await saveSettings({ alertsEnabled: true });
    expect((await runAlertChecks()).newAlerts).toBe(7);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("marks alerts not sent when email isn't set up", async () => {
    await seed();
    vi.stubEnv("RESEND_API_KEY", "");
    const r = await runAlertChecks();
    expect(r.emails.every((e) => e.status === "skipped")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("only alerts on spikes in the latest 3 days of data", async () => {
    await seed({ spikeDay: 9 });
    const r = await runAlertChecks();
    expect(r.spikesFound).toBe(0);
  });

  it("saves the result of the last run", async () => {
    await seed();
    const result = await runAlertChecks();
    const last = await getLastAlertRun();
    expect(last?.result).toEqual(result);
    expect(last?.at).toBeInstanceOf(Date);
  });

  it("lists alert history newest first, up to the limit", async () => {
    await seed();
    await runAlertChecks();
    const { alerts } = await collections();
    await alerts.updateOne({ _id: "budget:over:2026-11:1" }, { $set: { createdAt: new Date(Date.now() + 60_000) } });
    const history = await getAlertHistory();
    expect(history).toHaveLength(7);
    expect(history[0]._id).toBe("budget:over:2026-11:1");
    expect(await getAlertHistory(2)).toHaveLength(2);
  });
});

describe("daily update", () => {
  const todayLabel = () => longDate(new Date());

  it("goes to the Settings recipients with their new alerts, spend and every budget", async () => {
    await seed();
    const result = await runAlertChecks({ daily: true });
    expect(result.emails).toEqual(
      expect.arrayContaining([
        { to: ["ops@example.com"], status: "sent", error: null, alerts: 6, daily: true },
        { to: ["finance@example.com"], status: "sent", error: null, alerts: 1 },
      ]),
    );
    const mails = sentTo();
    expect(mails).toHaveLength(2);
    const ops = mails.find((m) => m.to[0] === "ops@example.com")!;
    expect(ops.subject).toBe(`[Cloud costs] Daily update for ${todayLabel()}: 6 new alerts`);
    expect(ops.text).toContain("Your daily update, based on billing data through 14 Nov 2026.");
    expect(ops.text).toContain("Team spiky spiked 50% on 14 Nov 2026");
    expect(ops.text).toContain("Month-to-date spend: ₹1,45,000");
    for (const name of ["Fine", "Forecast", "Over"]) expect(ops.text).toContain(`Budget "${name}": `);
    expect(ops.text.indexOf("Team spiky spiked")).toBeLessThan(ops.text.indexOf("Month-to-date spend"));
    const finance = mails.find((m) => m.to[0] === "finance@example.com")!;
    expect(finance.subject).toMatch(/^\[Cloud cost alert\] Budget "Forecast" is forecast to overrun/);
    expect(finance.text).not.toContain("Month-to-date spend");
    expect(await getLastDailyUpdate()).toBeInstanceOf(Date);
  });

  it("still goes out when nothing is new", async () => {
    await seed();
    await runAlertChecks();
    respondWith(200);
    const result = await runAlertChecks({ daily: true });
    expect(result).toMatchObject({ newAlerts: 0, emails: [{ to: ["ops@example.com"], status: "sent", error: null, alerts: 0, daily: true }] });
    const [mail] = sentTo();
    expect(sentTo()).toHaveLength(1);
    expect(mail.subject).toBe(`[Cloud costs] Daily update for ${todayLabel()}: no new alerts`);
    expect(mail.text).toContain("No new cost alerts");
    expect(mail.text).toContain('Budget "Over": 145% of ₹1,00,000 used');
  });

  it("is sent once a day, even when the schedule fires twice at the same moment", async () => {
    await seed();
    await runAlertChecks();
    respondWith(200);
    await Promise.all([runAlertChecks({ daily: true }), runAlertChecks({ daily: true })]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await runAlertChecks({ daily: true })).emails).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("isn't sent by the manual check", async () => {
    await seed();
    await runAlertChecks();
    respondWith(200);
    expect((await runAlertChecks()).emails).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await getLastDailyUpdate()).toBeNull();
  });

  it("is retried by a later run when sending fails, keeping the previous day's record", async () => {
    await seed();
    await runAlertChecks();
    const { meta } = await collections();
    const yesterday = { _id: "dailyUpdate", value: "2026-01-01", at: new Date("2026-01-01T08:05:00Z") };
    await meta.insertOne(yesterday);
    respondWith(500);
    expect((await runAlertChecks({ daily: true })).emails).toEqual([
      { to: ["ops@example.com"], status: "failed", error: "Resend 500: boom", alerts: 0, daily: true },
    ]);
    expect(await meta.findOne({ _id: "dailyUpdate" })).toEqual(yesterday);
    respondWith(200);
    expect((await runAlertChecks({ daily: true })).emails[0]).toMatchObject({ status: "sent", daily: true });
    expect(await getLastDailyUpdate()).not.toEqual(yesterday.at);
  });

  it("fails loudly on a database error instead of treating it as already sent", async () => {
    await seed();
    const spy = vi.spyOn(Collection.prototype, "findOneAndUpdate").mockRejectedValueOnce(Object.assign(new Error("not primary"), { code: 10107 }));
    await expect(runAlertChecks({ daily: true })).rejects.toThrow("not primary");
    spy.mockRestore();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("waits while emails are paused or nobody is set to receive them", async () => {
    await seed();
    await runAlertChecks();
    respondWith(200);
    await saveSettings({ alertsEnabled: false });
    expect((await runAlertChecks({ daily: true })).emails[0]).toMatchObject({ status: "skipped", daily: true });
    await saveSettings({ alertsEnabled: true, recipients: [] });
    expect((await runAlertChecks({ daily: true })).emails[0]).toMatchObject({ status: "skipped", daily: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await getLastDailyUpdate()).toBeNull();
    await saveSettings({ recipients: ["ops@example.com"] });
    expect((await runAlertChecks({ daily: true })).emails[0]).toMatchObject({ status: "sent", daily: true });
  });
});
