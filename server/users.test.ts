import { Collection } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionCookieFrom, sessionFor, setupApi } from "@/test/api.test";
import { TEST_PASSWORD } from "@/test/fixtures.test";
import { createUser } from "@/lib/auth";
import { collections } from "@/lib/mongodb";

const { api } = setupApi();

const roleOf = async (email: string) => (await (await collections()).users.findOne({ _id: email }))?.role;
const user = (email: string) => `/api/users/${encodeURIComponent(email)}`;

/** Sends the request signed out and as a plain user, expecting 401 and then 403 with the usual messages. */
async function refusedForNonAdmins(send: (cookie?: string) => PromiseLike<{ status: number; body: { error?: string } }>) {
  const out = await send();
  expect(out.status).toBe(401);
  expect(out.body.error).toBe("Sign in as an admin to do that.");
  const { cookie } = await sessionFor("user");
  const viewer = await send(cookie);
  expect(viewer.status).toBe(403);
  expect(viewer.body.error).toBe("Only admins can do that.");
}

describe("POST /api/users", () => {
  const add = (cookie: string | undefined, fields: Record<string, string> = {}) =>
    api()
      .post("/api/users")
      .set("Cookie", cookie ?? "")
      .type("form")
      .send({ email: "new@example.com", name: "New", role: "user", password: TEST_PASSWORD, ...fields });

  it("is admin-only", async () => {
    await refusedForNonAdmins((cookie) => add(cookie));
    expect(await (await collections()).users.countDocuments({ _id: "new@example.com" })).toBe(0);
  });

  it("adds users, and admins when the owner asks", async () => {
    const { cookie } = await sessionFor("admin", { firstAdmin: true });
    const res = await add(cookie);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: "Added New. Share the password with them privately." });
    await add(cookie, { email: "boss@example.com", name: "Boss", role: "admin" });
    await add(cookie, { email: "odd@example.com", name: "Odd", role: "superuser" });
    expect(await roleOf("boss@example.com")).toBe("admin");
    expect(await roleOf("odd@example.com")).toBe("user");
  });

  it.each([
    [{ email: "bad" }, "Enter a valid email address."],
    [{ name: "" }, "Enter a name."],
    [{ password: "short" }, "Passwords need at least 10 characters."],
  ])("rejects %o", async (fields, error) => {
    const { cookie } = await sessionFor("admin");
    const res = await add(cookie, fields);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error });
  });

  it("refuses a duplicate email", async () => {
    const { cookie } = await sessionFor("admin");
    await add(cookie);
    const res = await add(cookie);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "There's already an account with that email." });
  });
});

describe("changing an account", () => {
  beforeEach(() => createUser({ email: "bob@example.com", name: "Bob", role: "user", password: TEST_PASSWORD }));

  it("is admin-only", async () => {
    await refusedForNonAdmins((cookie) => api().delete(user("bob@example.com")).set("Cookie", cookie ?? ""));
    await refusedForNonAdmins((cookie) => api().patch(user("bob@example.com")).set("Cookie", cookie ?? "").send({ role: "admin" }));
    await refusedForNonAdmins((cookie) => api().put(`${user("bob@example.com")}/password`).set("Cookie", cookie ?? "").send({ password: "fresh-password-1" }));
    expect(await roleOf("bob@example.com")).toBe("user");
  });

  it("changes roles", async () => {
    const { cookie } = await sessionFor("admin", { firstAdmin: true });
    const res = await api().patch(user("bob@example.com")).set("Cookie", cookie).type("form").send({ role: "admin" });
    expect(res.body).toEqual({ ok: "Updated bob@example.com." });
    expect(await roleOf("bob@example.com")).toBe("admin");
  });

  it("sets a new password and signs them out everywhere", async () => {
    const { cookie } = await sessionFor("admin");
    const { users } = await collections();
    const before = (await users.findOne({ _id: "bob@example.com" }))!.sessionVersion;
    const res = await api().put(`${user("bob@example.com")}/password`).set("Cookie", cookie).type("form").send({ password: "fresh-password-1" });
    expect(res.body).toEqual({ ok: "New password set for bob@example.com. They've been signed out everywhere." });
    expect((await users.findOne({ _id: "bob@example.com" }))!.sessionVersion).toBe(before + 1);
    const weak = await api().put(`${user("bob@example.com")}/password`).set("Cookie", cookie).send({ password: "short" });
    expect(weak.status).toBe(400);
    expect(weak.body).toEqual({ error: "Passwords need at least 10 characters." });
  });

  it("removes accounts but never the owner", async () => {
    const { cookie, email: admin } = await sessionFor("admin");
    expect((await api().delete(user("bob@example.com")).set("Cookie", cookie)).body).toEqual({ ok: "Removed bob@example.com." });
    const gone = await api().delete(user("bob@example.com")).set("Cookie", cookie);
    expect(gone.status).toBe(404);
    expect(gone.body).toEqual({ error: "No such account." });
    // the only admin is the owner (oldest admin), and nobody changes the owner here
    for (const res of [
      await api().delete(user(admin)).set("Cookie", cookie),
      await api().patch(user(admin)).set("Cookie", cookie).send({ role: "user" }),
      await api().put(`${user(admin)}/password`).set("Cookie", cookie).send({ password: "fresh-password-1" }),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/^Nobody can change the owner's account/);
    }
    expect(await roleOf(admin)).toBe("admin");
  });

  it("answers 404 for an address that isn't an email", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await api().patch(user("nope")).set("Cookie", cookie).send({ role: "admin" });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "No such account." });
  });

  it("hides unexpected errors instead of showing them to the client", async () => {
    const { cookie } = await sessionFor("admin");
    const spy = vi.spyOn(Collection.prototype, "deleteOne").mockRejectedValueOnce(new Error("connection reset"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await api().delete(user("bob@example.com")).set("Cookie", cookie);
    spy.mockRestore();
    vi.restoreAllMocks();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Something went wrong. See the server logs." });
  });
});

describe("owner and admins", () => {
  const OWNER = "owner@example.com";
  const onlyOwnerAdmins = /^Only the owner can change admin accounts\.$/;
  const change = (cookie: string, email: string) => [
    () => api().patch(user(email)).set("Cookie", cookie).send({ role: "user" }),
    () => api().delete(user(email)).set("Cookie", cookie),
    () => api().put(`${user(email)}/password`).set("Cookie", cookie).send({ password: "taken-over-pass" }),
  ];

  beforeEach(async () => {
    // the owner is the set-up account, made earlier than everyone else
    await createUser({ email: OWNER, name: "Owner", role: "admin", password: TEST_PASSWORD, firstAdmin: true });
    await createUser({ email: "bob@example.com", name: "Bob", role: "user", password: TEST_PASSWORD });
    await createUser({ email: "other-admin@example.com", name: "Other", role: "admin", password: TEST_PASSWORD });
  });

  it("stops a second admin from locking out the owner or other admins", async () => {
    const { cookie, email: admin } = await sessionFor("admin");
    const { users } = await collections();
    const ownerBefore = await users.findOne({ _id: OWNER });

    for (const send of change(cookie, OWNER)) expect((await send()).body.error).toMatch(/^Nobody can change the owner's account/);
    for (const send of [...change(cookie, "other-admin@example.com"), ...change(cookie, admin)]) {
      const res = await send();
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(onlyOwnerAdmins);
    }
    const promote = await api().patch(user("bob@example.com")).set("Cookie", cookie).send({ role: "admin" });
    expect(promote.status).toBe(403);
    expect(promote.body).toEqual({ error: "Only the owner can make someone an admin." });
    const sneaky = await api().post("/api/users").set("Cookie", cookie).send({ email: "sneaky@example.com", name: "New", role: "admin", password: TEST_PASSWORD });
    expect(sneaky.body).toEqual({ error: "Only the owner can make someone an admin." });

    expect(await users.findOne({ _id: OWNER })).toEqual(ownerBefore); // untouched: same role, hash and session version
    expect(await roleOf("other-admin@example.com")).toBe("admin");
    expect(await roleOf("bob@example.com")).toBe("user");
    expect(await users.countDocuments({ _id: "sneaky@example.com" })).toBe(0);
  });

  it("still lets a second admin look after regular users", async () => {
    const { cookie } = await sessionFor("admin");
    expect((await api().post("/api/users").set("Cookie", cookie).send({ email: "new@example.com", name: "New", role: "user", password: TEST_PASSWORD })).body.ok).toMatch(/^Added New/);
    expect((await api().put(`${user("bob@example.com")}/password`).set("Cookie", cookie).send({ password: "fresh-password-1" })).body.ok).toMatch(/^New password set/);
    expect((await api().patch(user("bob@example.com")).set("Cookie", cookie).send({ role: "user" })).body).toEqual({ ok: "Updated bob@example.com." });
    expect((await api().delete(user("bob@example.com")).set("Cookie", cookie)).body).toEqual({ ok: "Removed bob@example.com." });
  });

  it("lets the owner add, demote, reset and remove admins", async () => {
    const login = await api().post("/api/auth/login").send({ email: OWNER, password: TEST_PASSWORD });
    const cookie = sessionCookieFrom(login)!;

    expect((await api().post("/api/users").set("Cookie", cookie).send({ email: "new-admin@example.com", name: "New", role: "admin", password: TEST_PASSWORD })).body.ok).toMatch(/^Added/);
    expect(await roleOf("new-admin@example.com")).toBe("admin");
    expect((await api().patch(user("bob@example.com")).set("Cookie", cookie).send({ role: "admin" })).body).toEqual({ ok: "Updated bob@example.com." });
    expect((await api().patch(user("other-admin@example.com")).set("Cookie", cookie).send({ role: "user" })).body).toEqual({ ok: "Updated other-admin@example.com." });
    expect((await api().put(`${user("new-admin@example.com")}/password`).set("Cookie", cookie).send({ password: "fresh-password-1" })).body.ok).toMatch(/^New password set/);
    expect((await api().delete(user("new-admin@example.com")).set("Cookie", cookie)).body).toEqual({ ok: "Removed new-admin@example.com." });
    expect((await api().patch(user(OWNER)).set("Cookie", cookie).send({ role: "user" })).body.error).toMatch(/^Nobody can change the owner's account/);
  });
});

describe("POST /api/account/password", () => {
  const change = (cookie: string | undefined, fields: Record<string, string> = {}) =>
    api()
      .post("/api/account/password")
      .set("Cookie", cookie ?? "")
      .type("form")
      .send({ current: TEST_PASSWORD, next: "brand-new-pass-1", confirm: "brand-new-pass-1", ...fields });

  it("needs a signed-in user", async () => {
    const res = await change(undefined);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Sign in first." });
  });

  it("checks the new password", async () => {
    const { cookie } = await sessionFor("user");
    expect((await change(cookie, { next: "short", confirm: "short" })).body).toEqual({ error: "Passwords need at least 10 characters." });
    expect((await change(cookie, { confirm: "something-else-1" })).body).toEqual({ error: "The new passwords don't match." });
    const wrong = await change(cookie, { current: "not-my-password" });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toEqual({ error: "Your current password is wrong." });
  });

  it("changes the password, keeps this session and ends the others", async () => {
    const { cookie, email } = await sessionFor("user");
    const res = await change(cookie);
    expect(res.body).toEqual({ ok: "Password changed. Other devices have been signed out." });
    const fresh = sessionCookieFrom(res)!;
    expect((await api().get("/api/session").set("Cookie", fresh)).body.user.email).toBe(email);
    expect((await api().get("/api/session").set("Cookie", cookie)).body.user).toBeNull();
  });

  it("hides unexpected errors", async () => {
    const { cookie } = await sessionFor("user");
    const spy = vi.spyOn(Collection.prototype, "updateOne").mockRejectedValueOnce(new Error("connection reset"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await change(cookie);
    spy.mockRestore();
    vi.restoreAllMocks();
    expect(res.status).toBe(500);
  });
});
