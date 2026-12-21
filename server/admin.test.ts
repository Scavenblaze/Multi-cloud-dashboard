import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionFor, setupApi } from "@/test/api.test";
import { insertCosts } from "@/test/fixtures.test";
import { createBudget } from "@/lib/budgets";
import { collections } from "@/lib/mongodb";
import { getSavedSettings, getSettings, saveSettings } from "@/lib/settings";

const { api } = setupApi();
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Send = (cookie: string) => PromiseLike<{ status: number; body: { error?: string } }>;

/** Sends the request signed out and as a plain user, expecting 401 and then 403. */
async function refusedForNonAdmins(send: Send) {
  const out = await send("");
  expect(out.status).toBe(401);
  expect(out.body.error).toBe("Sign in as an admin to do that.");
  const { cookie } = await sessionFor("user");
  const viewer = await send(cookie);
  expect(viewer.status).toBe(403);
  expect(viewer.body.error).toBe("Only admins can do that.");
}

describe("POST /api/data/sample and DELETE /api/data", () => {
  it("are admin-only", async () => {
    await refusedForNonAdmins((c) => api().post("/api/data/sample").set("Cookie", c));
    await refusedForNonAdmins((c) => api().delete("/api/data").set("Cookie", c));
    expect(await (await collections()).costs.countDocuments()).toBe(0);
  });

  it("load and clear the sample data for admins", async () => {
    const { cookie } = await sessionFor("admin");
    expect((await api().post("/api/data/sample").set("Cookie", cookie)).body).toEqual({ ok: true });
    const { costs, budgets, users } = await collections();
    expect(await costs.countDocuments()).toBeGreaterThan(0);
    expect(await budgets.countDocuments()).toBe(5);
    expect((await api().delete("/api/data").set("Cookie", cookie)).body).toEqual({ ok: true });
    expect(await costs.countDocuments()).toBe(0);
    expect(await users.countDocuments()).toBe(1); // accounts stay
  });
});

describe("POST /api/alerts/run", () => {
  it("is admin-only", async () => {
    await refusedForNonAdmins((c) => api().post("/api/alerts/run").set("Cookie", c));
  });

  it("runs the checks for admins", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await api().post("/api/alerts/run").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ result: { checkedThrough: null, spikesFound: 0, newAlerts: 0, emails: [] } });
  });

  it("reports why a run failed", async () => {
    const { cookie } = await sessionFor("admin");
    const alerts = await import("@/lib/alerts");
    vi.spyOn(alerts, "runAlertChecks").mockRejectedValue(new Error("Resend is down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await api().post("/api/alerts/run").set("Cookie", cookie);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Resend is down" });
  });
});

describe("POST /api/budgets", () => {
  const valid = { name: "Cloud", scope: "total", monthlyLimit: "50000", emails: "" };
  const create = (cookie: string, fields: Record<string, string>) => api().post("/api/budgets").set("Cookie", cookie).type("form").send(fields);

  it("is admin-only", async () => {
    await refusedForNonAdmins((c) => create(c, valid));
    expect(await (await collections()).budgets.countDocuments()).toBe(0);
  });

  it.each([
    [{ ...valid, name: "  " }, "Give the budget a name."],
    [{ ...valid, monthlyLimit: "0" }, "Monthly limit must be a positive number."],
    [{ ...valid, monthlyLimit: "lots" }, "Monthly limit must be a positive number."],
    [{ ...valid, scope: "provider:oracle" }, "Unknown provider."],
    [{ ...valid, scope: "team:  " }, "Pick a team."],
  ])("rejects %o", async (fields, error) => {
    const { cookie } = await sessionFor("admin");
    const res = await create(cookie, fields);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error });
  });

  it("creates total, provider and team budgets with the saved warning level", async () => {
    const { cookie } = await sessionFor("admin");
    await saveSettings({ budgetWarnAt: 0.7 });
    const res = await create(cookie, valid);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true, id: expect.any(String) });
    await create(cookie, { ...valid, name: "GCP", scope: "provider:gcp", emails: "a@x.io, nope" });
    await create(cookie, { ...valid, name: "Data", scope: "team: Data-Eng " });
    const list = await (await collections()).budgets.find().sort({ createdAt: 1 }).toArray();
    expect(list.map((b) => [b.name, b.scopeType, b.scopeValue, b.monthlyLimit])).toEqual([
      ["Cloud", "total", null, 50000],
      ["GCP", "provider", "gcp", 50000],
      ["Data", "team", "data-eng", 50000],
    ]);
    expect(list[0]._id).toBe(res.body.id);
    expect(list[1].emails).toEqual(["a@x.io"]);
    expect(list[0].thresholds).toEqual([0.7, 1]);
  });

  it("defaults to all clouds when no scope is sent", async () => {
    const { cookie } = await sessionFor("admin");
    await api().post("/api/budgets").set("Cookie", cookie).send({ name: "All", monthlyLimit: 10 });
    expect((await (await collections()).budgets.findOne({}))?.scopeType).toBe("total");
  });
});

describe("DELETE /api/budgets/:id", () => {
  it("is admin-only and deletes for admins", async () => {
    await createBudget({ _id: "b1", name: "B", scopeType: "total", scopeValue: null, monthlyLimit: 1, thresholds: [], emails: [] });
    await refusedForNonAdmins((c) => api().delete("/api/budgets/b1").set("Cookie", c));
    const { budgets } = await collections();
    expect(await budgets.countDocuments()).toBe(1);
    const { cookie } = await sessionFor("admin");
    expect((await api().delete("/api/budgets/b1").set("Cookie", cookie)).body).toEqual({ ok: true });
    expect((await api().delete("/api/budgets/missing").set("Cookie", cookie)).status).toBe(200);
    expect(await budgets.countDocuments()).toBe(0);
  });
});

describe("POST /api/email/test", () => {
  const send = (cookie: string, fields: Record<string, string> = {}) => api().post("/api/email/test").set("Cookie", cookie).type("form").send(fields);

  it("is admin-only", async () => {
    await refusedForNonAdmins((c) => send(c, { to: "a@x.io" }));
  });

  it("needs somebody to send to", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await send(cookie, { to: "" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Enter an address, or add default recipients above." });
  });

  it("sends to the typed address, or to the default recipients", async () => {
    const { cookie } = await sessionFor("admin");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await send(cookie, { to: "me@x.io" })).body).toEqual({ ok: "Sent to me@x.io" });
    await saveSettings({ recipients: ["ops@x.io", "cfo@x.io"] });
    expect((await send(cookie)).body).toEqual({ ok: "Sent to ops@x.io, cfo@x.io" });
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).subject).toBe("[Cloud cost alert] Test email");
  });

  it("reports why an email wasn't sent", async () => {
    const { cookie } = await sessionFor("admin");
    const skipped = await send(cookie, { to: "me@x.io" });
    expect(skipped.status).toBe(503);
    expect(skipped.body.error).toMatch(/RESEND_API_KEY/);
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad", { status: 422 })));
    const failed = await send(cookie, { to: "me@x.io" });
    expect(failed.status).toBe(502);
    expect(failed.body).toEqual({ error: "Resend 422: bad" });
  });
});

describe("PUT /api/settings", () => {
  const save = (cookie: string, fields: Record<string, string>) => api().put("/api/settings").set("Cookie", cookie).type("form").send(fields);
  const asAdmin = async () => (await sessionFor("admin")).cookie;

  it("is admin-only", async () => {
    await refusedForNonAdmins((c) => save(c, { _fields: "spikeThreshold", spikeThreshold: "50" }));
    expect((await getSettings()).spikeThreshold).toBe(0.4);
  });

  it("needs at least one known field", async () => {
    const cookie = await asAdmin();
    expect((await save(cookie, { _fields: "" })).body).toEqual({ error: "Nothing to save." });
    const res = await save(cookie, { _fields: "passwordHash,role" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Nothing to save." });
  });

  it("ignores prototype names among the fields, when saving and when resetting", async () => {
    const cookie = await asAdmin();
    const sneaky = "__proto__,constructor,prototype,toString,spikeThreshold";
    expect((await save(cookie, { _fields: sneaky, spikeThreshold: "60", constructor: "y" })).body).toEqual({ ok: "Saved." });
    expect(await getSavedSettings()).toEqual({ spikeThreshold: 0.6 });
    expect((await save(cookie, { _fields: sneaky, _intent: "reset" })).body).toEqual({ ok: "Back to defaults." });
    expect(await getSavedSettings()).toEqual({});
    expect(({} as Record<string, unknown>).spikeThreshold).toBeUndefined(); // Object.prototype untouched
  });

  it("saves every kind of field, converting percentages", async () => {
    const cookie = await asAdmin();
    const res = await save(cookie, {
      _fields: "requireLogin,alertsEnabled,recipients,senderName,spikeThreshold,spikeMinDelta,budgetWarnAt,idleAvgCpu,idleMaxCpu,oversizedAvgCpu,oversizedMaxCpu,oversizedMinVcpus,usdInrRate,defaultDays",
      requireLogin: "on",
      recipients: "ops@x.io; cfo@x.io",
      senderName: ' Finance <Bot>"\n ',
      spikeThreshold: "25",
      spikeMinDelta: "500",
      budgetWarnAt: "90",
      idleAvgCpu: "3",
      idleMaxCpu: "10",
      oversizedAvgCpu: "15",
      oversizedMaxCpu: "40",
      oversizedMinVcpus: "7.6",
      usdInrRate: "90",
      defaultDays: "7",
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: "Saved." });
    expect(await getSettings()).toEqual({
      requireLogin: true,
      alertsEnabled: false,
      recipients: ["ops@x.io", "cfo@x.io"],
      senderName: "Finance Bot",
      spikeThreshold: 0.25,
      spikeMinDelta: 500,
      budgetWarnAt: 0.9,
      idleAvgCpu: 3,
      idleMaxCpu: 10,
      oversizedAvgCpu: 15,
      oversizedMaxCpu: 40,
      oversizedMinVcpus: 8,
      usdInrRate: 90,
      defaultDays: 7,
    });
  });

  it("reads JSON booleans like checkboxes", async () => {
    const cookie = await asAdmin();
    await api().put("/api/settings").set("Cookie", cookie).send({ _fields: "requireLogin,alertsEnabled", requireLogin: true, alertsEnabled: false });
    const s = await getSettings();
    expect([s.requireLogin, s.alertsEnabled]).toEqual([true, false]);
    // other JSON values arrive as text, as a form field would: lists comma-separated
    await api().put("/api/settings").set("Cookie", cookie).send({ _fields: "recipients,spikeMinDelta", recipients: ["a@x.io", "b@x.io"], spikeMinDelta: 750, ignored: null });
    expect(await getSettings()).toMatchObject({ recipients: ["a@x.io", "b@x.io"], spikeMinDelta: 750 });
    const odd = await api().put("/api/settings").set("Cookie", cookie).send({ _fields: "senderName", senderName: { nested: true } });
    expect(odd.body).toEqual({ ok: "Saved." });
    expect((await getSettings()).senderName).toBe("{nested:true}"); // quotes are stripped from sender names
  });

  it.each([
    [{ _fields: "spikeThreshold", spikeThreshold: "4" }, "Spike threshold must be between 5 and 1000."],
    [{ _fields: "spikeThreshold", spikeThreshold: "" }, "Spike threshold must be between 5 and 1000."],
    [{ _fields: "spikeMinDelta", spikeMinDelta: "-1" }, "Minimum increase must be between 0 and 10000000."],
    [{ _fields: "budgetWarnAt", budgetWarnAt: "100" }, "Early warning must be between 10 and 99."],
    [{ _fields: "idleAvgCpu", idleAvgCpu: "101" }, "CPU limits must be between 0 and 100."],
    [{ _fields: "oversizedMinVcpus", oversizedMinVcpus: "0" }, "Minimum vCPUs must be between 1 and 512."],
    [{ _fields: "usdInrRate", usdInrRate: "abc" }, "Exchange rate must be between 1 and 1000."],
    [{ _fields: "defaultDays", defaultDays: "45" }, "Pick one of the listed periods."],
    [{ _fields: "recipients", recipients: "ok@x.io, nope" }, "Not an email address: nope"],
    [{ _fields: "senderName", senderName: "<>" }, "Sender name must be 1 to 60 characters."],
    [{ _fields: "senderName", senderName: "x".repeat(61) }, "Sender name must be 1 to 60 characters."],
    [{ _fields: "idleAvgCpu,idleMaxCpu", idleAvgCpu: "20", idleMaxCpu: "10" }, "For idle VMs, the average CPU limit can't be above the peak limit."],
    [{ _fields: "oversizedAvgCpu,oversizedMaxCpu", oversizedAvgCpu: "60", oversizedMaxCpu: "50" }, "For oversized VMs, the average CPU limit can't be above the peak limit."],
  ])("rejects %o", async (fields, error) => {
    const res = await save(await asAdmin(), fields);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error });
    expect(await (await collections()).meta.findOne({ _id: "settings" })).toBeNull();
  });

  it("resets the given fields to their defaults", async () => {
    const cookie = await asAdmin();
    await saveSettings({ spikeThreshold: 0.9, usdInrRate: 95 });
    expect((await save(cookie, { _fields: "spikeThreshold", _intent: "reset" })).body).toEqual({ ok: "Back to defaults." });
    const s = await getSettings();
    expect(s.spikeThreshold).toBe(0.4);
    expect(s.usdInrRate).toBe(95);
  });

  it("re-converts existing dollar records when asked", async () => {
    const cookie = await asAdmin();
    await insertCosts([{ date: "2026-11-01", cost: 880, sourceCurrency: "USD", fxRate: 88 }]);
    expect((await save(cookie, { _fields: "usdInrRate", usdInrRate: "90", reconvert: "on" })).body).toEqual({
      ok: "Saved. Re-converted 1 existing record at ₹90.",
    });
    expect((await (await collections()).costs.findOne({}))?.cost).toBe(900);
  });
});
