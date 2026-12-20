import { Collection } from "mongodb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/test/db.test";
import { cookieJar, RedirectError, refreshMock } from "@/test/next-mocks.test";
import { insertCosts, signInAs, TEST_PASSWORD } from "@/test/fixtures.test";
import { createUser, getCurrentUser, signIn } from "@/lib/auth";
import { createBudget } from "@/lib/budgets";
import { collections } from "@/lib/mongodb";
import { getSettings, saveSettings } from "@/lib/settings";
import { SESSION_COOKIE } from "@/lib/session";
import {
  changePasswordAction,
  clearDataAction,
  createBudgetAction,
  createUserAction,
  deleteBudgetAction,
  loadSampleAction,
  runAlertsAction,
  saveSettingsAction,
  sendTestEmailAction,
  setupAdminAction,
  signInAction,
  signOutAction,
  updateUserAction,
} from "./actions";

setupTestDb({ resetEach: true });

beforeEach(() => {
  cookieJar.clear();
  refreshMock.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
};

/** Runs `fn` signed out and as a plain user, expecting it to be refused both times. */
async function refusedForNonAdmins(fn: () => Promise<unknown>, check: (outcome: unknown) => void) {
  for (const who of ["signed out", "user"] as const) {
    cookieJar.clear();
    if (who === "user") await signInAs("user");
    const outcome = await fn().then((v) => v, (e: unknown) => e);
    check(outcome);
  }
  expect(refreshMock).not.toHaveBeenCalled();
}
const isAuthError = (o: unknown) => expect(String((o as Error).message)).toMatch(/Sign in as an admin|Only admins can do that/);
const hasAuthError = (o: unknown) => expect((o as { error: string }).error).toMatch(/Sign in as an admin|Only admins can do that/);

describe("loadSampleAction and clearDataAction", () => {
  it("are admin-only", async () => {
    await refusedForNonAdmins(() => loadSampleAction(), isAuthError);
    await refusedForNonAdmins(() => clearDataAction(), isAuthError);
    const { costs } = await collections();
    expect(await costs.countDocuments()).toBe(0);
  });
  it("load and clear the sample data for admins", async () => {
    await signInAs("admin");
    await loadSampleAction();
    const { costs, budgets } = await collections();
    expect(await costs.countDocuments()).toBeGreaterThan(0);
    expect(await budgets.countDocuments()).toBe(5);
    await clearDataAction();
    expect(await costs.countDocuments()).toBe(0);
    expect(refreshMock).toHaveBeenCalledTimes(2);
  });
});

describe("runAlertsAction", () => {
  it("is admin-only", async () => {
    await refusedForNonAdmins(() => runAlertsAction(), hasAuthError);
  });
  it("runs the checks for admins", async () => {
    await signInAs("admin");
    expect(await runAlertsAction()).toEqual({ result: { checkedThrough: null, spikesFound: 0, newAlerts: 0, emails: [] } });
    expect(refreshMock).toHaveBeenCalled();
  });
});

describe("createBudgetAction", () => {
  const valid = { name: "Cloud", scope: "total", monthlyLimit: "50000", emails: "" };

  it("is admin-only", async () => {
    await refusedForNonAdmins(() => createBudgetAction(null, form(valid)), hasAuthError);
    const { budgets } = await collections();
    expect(await budgets.countDocuments()).toBe(0);
  });

  it.each([
    [{ ...valid, name: "  " }, "Give the budget a name."],
    [{ ...valid, monthlyLimit: "0" }, "Monthly limit must be a positive number."],
    [{ ...valid, monthlyLimit: "lots" }, "Monthly limit must be a positive number."],
    [{ ...valid, scope: "provider:oracle" }, "Unknown provider."],
    [{ ...valid, scope: "team:  " }, "Pick a team."],
  ])("rejects %o", async (fields, error) => {
    await signInAs("admin");
    expect(await createBudgetAction(null, form(fields))).toEqual({ error });
  });

  it("creates total, provider and team budgets with the saved warning level", async () => {
    await signInAs("admin");
    await saveSettings({ budgetWarnAt: 0.7 });
    expect(await createBudgetAction(null, form(valid))).toEqual({ ok: true });
    await createBudgetAction(null, form({ ...valid, name: "GCP", scope: "provider:gcp", emails: "a@x.io, nope" }));
    await createBudgetAction(null, form({ ...valid, name: "Data", scope: "team: Data-Eng " }));
    const { budgets } = await collections();
    const list = await budgets.find().sort({ createdAt: 1 }).toArray();
    expect(list.map((b) => [b.name, b.scopeType, b.scopeValue, b.monthlyLimit])).toEqual([
      ["Cloud", "total", null, 50000],
      ["GCP", "provider", "gcp", 50000],
      ["Data", "team", "data-eng", 50000],
    ]);
    expect(list[1].emails).toEqual(["a@x.io"]);
    expect(list[0].thresholds).toEqual([0.7, 1]);
    expect(refreshMock).toHaveBeenCalledTimes(3);
  });
});

describe("deleteBudgetAction", () => {
  it("is admin-only and deletes for admins", async () => {
    await createBudget({ _id: "b1", name: "B", scopeType: "total", scopeValue: null, monthlyLimit: 1, thresholds: [], emails: [] });
    await refusedForNonAdmins(() => deleteBudgetAction(form({ id: "b1" })), isAuthError);
    const { budgets } = await collections();
    expect(await budgets.countDocuments()).toBe(1);
    await signInAs("admin");
    await deleteBudgetAction(form({ id: "b1" }));
    await deleteBudgetAction(form({}));
    expect(await budgets.countDocuments()).toBe(0);
  });
});

describe("sendTestEmailAction", () => {
  it("is admin-only", async () => {
    await refusedForNonAdmins(() => sendTestEmailAction(null, form({ to: "a@x.io" })), hasAuthError);
  });
  it("needs somebody to send to", async () => {
    await signInAs("admin");
    expect(await sendTestEmailAction(null, form({ to: "" }))).toEqual({ error: "Enter an address, or add default recipients above." });
  });
  it("sends to the typed address, or to the default recipients", async () => {
    await signInAs("admin");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendTestEmailAction(null, form({ to: "me@x.io" }))).toEqual({ ok: "Sent to me@x.io" });
    await saveSettings({ recipients: ["ops@x.io", "cfo@x.io"] });
    expect(await sendTestEmailAction(null, form({}))).toEqual({ ok: "Sent to ops@x.io, cfo@x.io" });
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).subject).toBe("[Cloud cost alert] Test email");
  });
  it("reports why an email wasn't sent", async () => {
    await signInAs("admin");
    expect((await sendTestEmailAction(null, form({ to: "me@x.io" })))?.error).toMatch(/RESEND_API_KEY/);
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad", { status: 422 })));
    expect(await sendTestEmailAction(null, form({ to: "me@x.io" }))).toEqual({ error: "Resend 422: bad" });
  });
});

describe("saveSettingsAction", () => {
  const save = (fields: Record<string, string>) => saveSettingsAction(null, form(fields));

  it("is admin-only", async () => {
    await refusedForNonAdmins(() => save({ _fields: "spikeThreshold", spikeThreshold: "50" }), hasAuthError);
    expect((await getSettings()).spikeThreshold).toBe(0.4);
  });

  it("needs at least one known field", async () => {
    await signInAs("admin");
    expect(await save({ _fields: "" })).toEqual({ error: "Nothing to save." });
    expect(await save({ _fields: "passwordHash,role" })).toEqual({ error: "Nothing to save." });
  });

  it("saves every kind of field, converting percentages", async () => {
    await signInAs("admin");
    const r = await save({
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
    expect(r).toMatchObject({ ok: "Saved." });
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
    expect(refreshMock).toHaveBeenCalled();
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
    await signInAs("admin");
    expect(await save(fields)).toEqual({ error });
    expect(await (await collections()).meta.findOne({ _id: "settings" })).toBeNull();
  });

  it("resets the given fields to their defaults", async () => {
    await signInAs("admin");
    await saveSettings({ spikeThreshold: 0.9, usdInrRate: 95 });
    expect(await save({ _fields: "spikeThreshold", _intent: "reset" })).toMatchObject({ ok: "Back to defaults." });
    const s = await getSettings();
    expect(s.spikeThreshold).toBe(0.4);
    expect(s.usdInrRate).toBe(95);
  });

  it("re-converts existing dollar records when asked", async () => {
    await signInAs("admin");
    await insertCosts([{ date: "2026-11-01", cost: 880, sourceCurrency: "USD", fxRate: 88 }]);
    expect(await save({ _fields: "usdInrRate", usdInrRate: "90", reconvert: "on" })).toMatchObject({
      ok: "Saved. Re-converted 1 existing record at ₹90.",
    });
    const { costs } = await collections();
    expect((await costs.findOne({}))?.cost).toBe(900);
  });
});

describe("signInAction", () => {
  beforeEach(() => createUser({ email: "ana@example.com", name: "Ana", role: "user", password: TEST_PASSWORD }));

  const signInWith = async (next?: string) => {
    const fields: Record<string, string> = { email: "ana@example.com", password: TEST_PASSWORD };
    if (next !== undefined) fields.next = next;
    return signInAction(null, form(fields)).then(
      () => "no redirect",
      (e: unknown) => (e instanceof RedirectError ? e.url : Promise.reject(e)),
    );
  };

  it("returns the error for a wrong password", async () => {
    expect(await signInAction(null, form({ email: "ana@example.com", password: "nope-nope-nope" }))).toEqual({ error: "Wrong email or password." });
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
  });

  it("signs in and goes to the requested page on this site", async () => {
    expect(await signInWith("/budgets?x=1#top")).toBe("/budgets?x=1#top");
    expect((await getCurrentUser())?.email).toBe("ana@example.com");
    expect(await signInWith("settings")).toBe("/settings");
    expect(await signInWith()).toBe("/");
  });

  it.each(["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "https://evil.example/x", "javascript:alert(1)", "http://[::1"])(
    "goes home instead of to %j",
    async (next) => {
      expect(await signInWith(next)).toBe("/");
    },
  );
});

describe("signOutAction", () => {
  it("ends the session and goes home", async () => {
    await signInAs("user");
    await expect(signOutAction()).rejects.toEqual(new RedirectError("/"));
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
  });
});

describe("setupAdminAction", () => {
  const setup = (fields: Partial<Record<"code" | "email" | "name" | "password", string>>) =>
    setupAdminAction(null, form({ code: "", email: "root@example.com", name: "Root", password: TEST_PASSWORD, ...fields }));

  it("creates the first admin, signs them in and opens Settings", async () => {
    await expect(setup({})).rejects.toEqual(new RedirectError("/settings"));
    expect(await getCurrentUser()).toEqual({ email: "root@example.com", name: "Root", role: "admin" });
  });

  it("checks the setup code when one is set", async () => {
    vi.stubEnv("SETUP_CODE", "abc123");
    expect(await setup({ code: "abc12" })).toEqual({ error: "That setup code is wrong." });
    expect(await setup({ code: "abc1234" })).toEqual({ error: "That setup code is wrong." });
    await expect(setup({ code: " abc123 " })).rejects.toBeInstanceOf(RedirectError);
  });

  it("requires a setup code in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await setup({})).toEqual({ error: "Set SETUP_CODE in the Vercel project first, then redeploy." });
    vi.stubEnv("SETUP_CODE", "abc123");
    expect(await setup({ code: "" })).toEqual({ error: "That setup code is wrong." });
  });

  it.each([
    [{ email: "nope" }, "Enter a valid email address."],
    [{ name: "  " }, "Enter your name."],
    [{ password: "short" }, "Passwords need at least 10 characters."],
  ])("rejects %o", async (fields, error) => {
    expect(await setup(fields)).toEqual({ error });
    expect(await (await collections()).users.countDocuments()).toBe(0);
  });

  it("refuses once an admin exists", async () => {
    await createUser({ email: "first@example.com", name: "First", role: "admin", password: TEST_PASSWORD });
    expect(await setup({})).toEqual({ error: "An admin account already exists. Sign in instead." });
  });
});

describe("createUserAction", () => {
  const add = (fields: Record<string, string>) =>
    createUserAction(null, form({ email: "new@example.com", name: "New", role: "user", password: TEST_PASSWORD, ...fields }));

  it("is admin-only", async () => {
    await refusedForNonAdmins(() => add({}), hasAuthError);
    expect(await (await collections()).users.countDocuments({ _id: "new@example.com" })).toBe(0);
  });

  it("adds users and admins", async () => {
    await signInAs("admin");
    expect(await add({})).toMatchObject({ ok: "Added New. Share the password with them privately." });
    await add({ email: "boss@example.com", name: "Boss", role: "admin" });
    await add({ email: "odd@example.com", name: "Odd", role: "superuser" });
    const { users } = await collections();
    expect((await users.findOne({ _id: "boss@example.com" }))?.role).toBe("admin");
    expect((await users.findOne({ _id: "odd@example.com" }))?.role).toBe("user");
  });

  it.each([
    [{ email: "bad" }, "Enter a valid email address."],
    [{ name: "" }, "Enter a name."],
    [{ password: "short" }, "Passwords need at least 10 characters."],
  ])("rejects %o", async (fields, error) => {
    await signInAs("admin");
    expect(await add(fields)).toMatchObject({ error });
  });

  it("refuses a duplicate email", async () => {
    await signInAs("admin");
    await add({});
    expect(await add({})).toMatchObject({ error: "There's already an account with that email." });
  });
});

describe("updateUserAction", () => {
  const update = (fields: Record<string, string>) => updateUserAction(null, form(fields));

  beforeEach(() => createUser({ email: "bob@example.com", name: "Bob", role: "user", password: TEST_PASSWORD }));

  it("is admin-only", async () => {
    await refusedForNonAdmins(() => update({ email: "bob@example.com", _intent: "remove" }), hasAuthError);
    expect(await (await collections()).users.countDocuments({ _id: "bob@example.com" })).toBe(1);
  });

  it("changes roles", async () => {
    await signInAs("admin");
    expect(await update({ email: "bob@example.com", role: "admin" })).toMatchObject({ ok: "Updated bob@example.com." });
    expect((await (await collections()).users.findOne({ _id: "bob@example.com" }))?.role).toBe("admin");
  });

  it("sets a new password and signs them out everywhere", async () => {
    await signInAs("admin");
    const { users } = await collections();
    const before = (await users.findOne({ _id: "bob@example.com" }))!.sessionVersion;
    expect(await update({ email: "bob@example.com", _intent: "password", password: "fresh-password-1" })).toMatchObject({
      ok: "New password set for bob@example.com. They've been signed out everywhere.",
    });
    expect((await users.findOne({ _id: "bob@example.com" }))!.sessionVersion).toBe(before + 1);
    expect(await update({ email: "bob@example.com", _intent: "password", password: "short" })).toMatchObject({ error: "Passwords need at least 10 characters." });
  });

  it("removes accounts but never the owner", async () => {
    const admin = await signInAs("admin");
    expect(await update({ email: "bob@example.com", _intent: "remove" })).toMatchObject({ ok: "Removed bob@example.com." });
    expect(await update({ email: "bob@example.com", _intent: "remove" })).toMatchObject({ error: "No such account." });
    for (const fields of <Record<string, string>[]>[{ _intent: "remove" }, { role: "user" }, { _intent: "password", password: "fresh-password-1" }]) {
      expect(await update({ email: admin, ...fields })).toMatchObject({ error: expect.stringMatching(/^Nobody can change the owner's account/) });
    }
    expect((await (await collections()).users.findOne({ _id: admin }))?.role).toBe("admin");
  });

  it("rejects an invalid email", async () => {
    await signInAs("admin");
    expect(await update({ email: "nope", role: "admin" })).toMatchObject({ error: "No such account." });
  });

  it("lets unexpected errors through instead of showing them in the form", async () => {
    await signInAs("admin");
    const spy = vi.spyOn(Collection.prototype, "deleteOne").mockRejectedValueOnce(new Error("connection reset"));
    await expect(update({ email: "bob@example.com", _intent: "remove" })).rejects.toThrow("connection reset");
    spy.mockRestore();
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe("owner and admins", () => {
  const OWNER = "owner@example.com";
  const update = (fields: Record<string, string>) => updateUserAction(null, form(fields));
  const add = (fields: Record<string, string>) => createUserAction(null, form({ name: "New", role: "user", password: TEST_PASSWORD, ...fields }));
  const roleOf = async (email: string) => (await (await collections()).users.findOne({ _id: email }))?.role;
  const onlyOwnerAdmins = /^Only the owner can change admin accounts\.$/;

  beforeEach(async () => {
    // the owner is the set-up account, made earlier than everyone else
    await createUser({ email: OWNER, name: "Owner", role: "admin", password: TEST_PASSWORD, firstAdmin: true });
    await createUser({ email: "bob@example.com", name: "Bob", role: "user", password: TEST_PASSWORD });
    await createUser({ email: "other-admin@example.com", name: "Other", role: "admin", password: TEST_PASSWORD });
  });

  it("stops a second admin from locking out the owner or other admins", async () => {
    const admin = await signInAs("admin");
    const { users } = await collections();
    const ownerBefore = await users.findOne({ _id: OWNER });

    for (const fields of <Record<string, string>[]>[{ role: "user" }, { _intent: "remove" }, { _intent: "password", password: "taken-over-pass" }]) {
      expect(await update({ email: OWNER, ...fields })).toMatchObject({ error: expect.stringMatching(/^Nobody can change the owner's account/) });
      expect(await update({ email: "other-admin@example.com", ...fields })).toMatchObject({ error: expect.stringMatching(onlyOwnerAdmins) });
      expect(await update({ email: admin, ...fields })).toMatchObject({ error: expect.stringMatching(onlyOwnerAdmins) });
    }
    expect(await update({ email: "bob@example.com", role: "admin" })).toMatchObject({ error: "Only the owner can make someone an admin." });
    expect(await add({ email: "sneaky@example.com", role: "admin" })).toMatchObject({ error: "Only the owner can make someone an admin." });

    expect(await users.findOne({ _id: OWNER })).toEqual(ownerBefore); // untouched: same role, hash and session version
    expect(await roleOf("other-admin@example.com")).toBe("admin");
    expect(await roleOf("bob@example.com")).toBe("user");
    expect(await users.countDocuments({ _id: "sneaky@example.com" })).toBe(0);
  });

  it("still lets a second admin look after regular users", async () => {
    await signInAs("admin");
    expect(await add({ email: "new@example.com" })).toMatchObject({ ok: expect.stringMatching(/^Added New/) });
    expect(await update({ email: "bob@example.com", _intent: "password", password: "fresh-password-1" })).toMatchObject({ ok: expect.stringMatching(/^New password set/) });
    expect(await update({ email: "bob@example.com", role: "user" })).toMatchObject({ ok: "Updated bob@example.com." });
    expect(await update({ email: "bob@example.com", _intent: "remove" })).toMatchObject({ ok: "Removed bob@example.com." });
  });

  it("lets the owner add, demote, reset and remove admins", async () => {
    expect(await signIn(OWNER, TEST_PASSWORD)).toBeNull();
    expect((await getCurrentUser())?.email).toBe(OWNER);

    expect(await add({ email: "new-admin@example.com", role: "admin" })).toMatchObject({ ok: expect.stringMatching(/^Added/) });
    expect(await roleOf("new-admin@example.com")).toBe("admin");
    expect(await update({ email: "bob@example.com", role: "admin" })).toMatchObject({ ok: "Updated bob@example.com." });
    expect(await update({ email: "other-admin@example.com", role: "user" })).toMatchObject({ ok: "Updated other-admin@example.com." });
    expect(await update({ email: "new-admin@example.com", _intent: "password", password: "fresh-password-1" })).toMatchObject({ ok: expect.stringMatching(/^New password set/) });
    expect(await update({ email: "new-admin@example.com", _intent: "remove" })).toMatchObject({ ok: "Removed new-admin@example.com." });
    expect(await update({ email: OWNER, role: "user" })).toMatchObject({ error: expect.stringMatching(/^Nobody can change the owner's account/) });
  });
});

describe("changePasswordAction", () => {
  const change = (fields: Record<string, string>) =>
    changePasswordAction(null, form({ current: TEST_PASSWORD, next: "brand-new-pass-1", confirm: "brand-new-pass-1", ...fields }));

  it("needs a signed-in user", async () => {
    expect(await change({})).toEqual({ error: "Sign in first." });
  });

  it("checks the new password", async () => {
    await signInAs("user");
    expect(await change({ next: "short", confirm: "short" })).toEqual({ error: "Passwords need at least 10 characters." });
    expect(await change({ confirm: "something-else-1" })).toEqual({ error: "The new passwords don't match." });
    expect(await change({ current: "not-my-password" })).toEqual({ error: "Your current password is wrong." });
  });

  it("lets unexpected errors through instead of showing them in the form", async () => {
    await signInAs("user");
    const spy = vi.spyOn(Collection.prototype, "updateOne").mockRejectedValueOnce(new Error("connection reset"));
    await expect(change({})).rejects.toThrow("connection reset");
    spy.mockRestore();
  });

  it("changes the password and keeps this session", async () => {
    const email = await signInAs("user");
    expect(await change({})).toMatchObject({ ok: "Password changed. Other devices have been signed out." });
    expect((await getCurrentUser())?.email).toBe(email);
  });
});
