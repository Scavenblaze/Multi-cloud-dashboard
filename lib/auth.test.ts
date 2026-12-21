import { Collection } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cookieJar } from "@/test/request-mocks.test";
import { setupTestDb } from "@/test/db.test";
import { collections } from "./mongodb";
import { decodeSession, SESSION_COOKIE } from "./session";
import {
  type AccountChange,
  assertMayChange,
  AuthError,
  changeOwnPassword,
  checkPassword,
  countUsers,
  createFirstAdmin,
  createUser,
  deleteUser,
  endSession,
  getCurrentUser,
  getOwnerEmail,
  hashPassword,
  listUsers,
  normalizeEmail,
  requireAdmin,
  requireUser,
  restoreAdmin,
  setPassword,
  setRole,
  signIn,
} from "./auth";

setupTestDb({ resetEach: true });
beforeEach(() => cookieJar.clear());

const PASSWORD = "correct-horse-1";
const addUser = (email: string, role: "admin" | "user" = "user", password = PASSWORD) =>
  createUser({ email, name: email.split("@")[0], role, password });

describe("password and email helpers", () => {
  it("hashes with a fresh salt each time", async () => {
    const [a, b] = await Promise.all([hashPassword("same-password"), hashPassword("same-password")]);
    expect(a).toMatch(/^scrypt\$/);
    expect(a).not.toBe(b);
  });
  it("normalises valid emails and rejects others", () => {
    expect(normalizeEmail("  Ana@Example.COM ")).toBe("ana@example.com");
    for (const bad of ["", "ana", "ana@", "a b@c.d", null, undefined, 42]) expect(normalizeEmail(bad)).toBeNull();
  });
  it("enforces password length", () => {
    expect(checkPassword("short")).toMatch(/10 characters/);
    expect(checkPassword("x".repeat(201))).toMatch(/too long/);
    expect(checkPassword("x".repeat(10))).toBeNull();
  });
});

describe("signIn", () => {
  it("signs in with the right password and sets a session cookie", async () => {
    await addUser("ana@example.com");
    expect(await signIn("ANA@example.com", PASSWORD)).toBeNull();
    const s = decodeSession(cookieJar.get(SESSION_COOKIE));
    expect(s?.sub).toBe("ana@example.com");
    expect(await getCurrentUser()).toEqual({ email: "ana@example.com", name: "ana", role: "user" });
    const { users } = await collections();
    expect((await users.findOne({ _id: "ana@example.com" }))?.lastLoginAt).toBeInstanceOf(Date);
  });
  it("gives the same answer for an unknown email and a wrong password", async () => {
    await addUser("ana@example.com");
    expect(await signIn("nobody@example.com", PASSWORD)).toBe("Wrong email or password.");
    expect(await signIn("ana@example.com", "wrong-password")).toBe("Wrong email or password.");
    expect(await signIn("not-an-email", PASSWORD)).toBe("Wrong email or password.");
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
  });
  it("locks the account after 8 failures, even for the right password", async () => {
    await addUser("ana@example.com");
    for (let i = 0; i < 7; i++) expect(await signIn("ana@example.com", "wrong-password")).toBe("Wrong email or password.");
    expect(await signIn("ana@example.com", "wrong-password")).toBe("Wrong email or password.");
    expect(await signIn("ana@example.com", PASSWORD)).toMatch(/Too many failed attempts/);
  });
  it("resets the failure count after a successful sign-in", async () => {
    await addUser("ana@example.com");
    for (let i = 0; i < 5; i++) await signIn("ana@example.com", "wrong-password");
    expect(await signIn("ana@example.com", PASSWORD)).toBeNull();
    for (let i = 0; i < 7; i++) await signIn("ana@example.com", "wrong-password");
    expect(await signIn("ana@example.com", PASSWORD)).toBeNull();
  });
  it("can't be raced past the lockout with parallel guesses", async () => {
    await addUser("ana@example.com");
    const results = await Promise.all(Array.from({ length: 30 }, () => signIn("ana@example.com", "wrong-password")));
    expect(results.filter((r) => r === "Wrong email or password.").length).toBeLessThanOrEqual(8);
    expect(await signIn("ana@example.com", PASSWORD)).toMatch(/Too many failed attempts/);
  });
  it("unlocks once the lock has expired", async () => {
    await addUser("ana@example.com");
    const { users } = await collections();
    await users.updateOne({ _id: "ana@example.com" }, { $set: { lockedUntil: new Date(Date.now() - 1000), failedLogins: 0 } });
    expect(await signIn("ana@example.com", PASSWORD)).toBeNull();
  });
});

describe("sessions", () => {
  it("has no user without a cookie, or with a forged one", async () => {
    expect(await getCurrentUser()).toBeNull();
    cookieJar.set(SESSION_COOKIE, "forged.token");
    expect(await getCurrentUser()).toBeNull();
  });
  it("ends every session when the password changes", async () => {
    await addUser("ana@example.com");
    await signIn("ana@example.com", PASSWORD);
    const old = cookieJar.get(SESSION_COOKIE)!;
    await setPassword("ana@example.com", "another-password-1");
    cookieJar.set(SESSION_COOKIE, old);
    expect(await getCurrentUser()).toBeNull();
  });
  it("ends the session when the account is removed, and a re-added account doesn't revive it", async () => {
    await addUser("bob@example.com");
    await signIn("bob@example.com", PASSWORD);
    const old = cookieJar.get(SESSION_COOKIE)!;
    await deleteUser("bob@example.com");
    expect(await getCurrentUser()).toBeNull();
    await addUser("bob@example.com");
    cookieJar.set(SESSION_COOKIE, old);
    expect(await getCurrentUser()).toBeNull();
  });
  it("signs out", async () => {
    await addUser("ana@example.com");
    await signIn("ana@example.com", PASSWORD);
    await endSession();
    expect(await getCurrentUser()).toBeNull();
  });
  it("reads the role fresh, so a demotion applies at once", async () => {
    await addUser("root@example.com", "admin");
    await addUser("ana@example.com", "admin");
    await signIn("ana@example.com", PASSWORD);
    expect((await requireAdmin()).email).toBe("ana@example.com");
    await setRole("ana@example.com", "user");
    await expect(requireAdmin()).rejects.toThrow("Only admins can do that.");
    expect((await requireUser()).role).toBe("user");
  });
  it("requires a session for requireUser and requireAdmin", async () => {
    await expect(requireUser()).rejects.toBeInstanceOf(AuthError);
    await expect(requireAdmin()).rejects.toThrow(/Sign in as an admin/);
  });
});

describe("accounts", () => {
  it("creates users and refuses duplicates", async () => {
    await addUser("ana@example.com");
    await expect(addUser("ana@example.com")).rejects.toThrow(/already an account/);
    expect(await countUsers()).toBe(1);
  });
  it("passes other database errors on instead of calling them duplicates", async () => {
    const spy = vi.spyOn(Collection.prototype, "insertOne").mockRejectedValueOnce(new Error("disk full"));
    const err = await addUser("ana@example.com").catch((e: unknown) => e);
    spy.mockRestore();
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(AuthError);
    expect((err as Error).message).toBe("disk full");
  });
  it("lists users without password hashes", async () => {
    await addUser("ana@example.com", "admin");
    await addUser("bob@example.com");
    const list = await listUsers();
    expect(list.map((u) => u._id)).toEqual(["ana@example.com", "bob@example.com"]);
    expect(list.every((u) => !("passwordHash" in u))).toBe(true);
  });
  it("starts sessions at a random version", async () => {
    const versions = new Set<number>();
    for (const e of ["a@x.io", "b@x.io", "c@x.io"]) versions.add((await addUser(e)).sessionVersion);
    expect(versions.size).toBe(3);
  });
  it("keeps at least one admin", async () => {
    await addUser("root@example.com", "admin");
    await expect(setRole("root@example.com", "user")).rejects.toThrow(/at least one admin/);
    await expect(deleteUser("root@example.com")).rejects.toThrow(/last admin/);
    await addUser("two@example.com", "admin");
    await setRole("root@example.com", "user");
    await expect(deleteUser("two@example.com")).rejects.toThrow(/last admin/);
    const { users } = await collections();
    expect(await users.countDocuments({ role: "admin" })).toBe(1);
  });
  it("ignores removing an account that doesn't exist", async () => {
    await expect(deleteUser("ghost@example.com")).resolves.toBeUndefined();
  });
  it("refuses to set a password for an unknown account", async () => {
    await expect(setPassword("ghost@example.com", "whatever-pass-1")).rejects.toThrow(/No such account/);
  });
});

describe("createFirstAdmin", () => {
  it("creates the first admin and signs them in", async () => {
    await createFirstAdmin({ email: "root@example.com", name: "Root", password: PASSWORD });
    expect((await getCurrentUser())?.role).toBe("admin");
  });
  it("refuses once any account exists", async () => {
    await addUser("ana@example.com");
    await expect(createFirstAdmin({ email: "root@example.com", name: "Root", password: PASSWORD })).rejects.toThrow(/already exists/);
  });
  it("creates only one admin when setup runs concurrently", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => createFirstAdmin({ email: `root${i}@example.com`, name: "Root", password: PASSWORD })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await countUsers()).toBe(1);
  });
});

describe("owner", () => {
  it("is the set-up account, else the oldest admin, else nobody", async () => {
    expect(await getOwnerEmail()).toBeNull();
    await addUser("viewer@example.com");
    expect(await getOwnerEmail()).toBeNull();
    await addUser("first@example.com", "admin");
    await addUser("second@example.com", "admin");
    expect(await getOwnerEmail()).toBe("first@example.com");
    await createUser({ email: "setup@example.com", name: "Setup", role: "admin", password: PASSWORD, firstAdmin: true });
    expect(await getOwnerEmail()).toBe("setup@example.com");
    // a marked account that is no longer an admin (from before owners existed) doesn't count
    const { users } = await collections();
    await users.updateOne({ _id: "setup@example.com" }, { $set: { role: "user" } });
    expect(await getOwnerEmail()).toBe("first@example.com");
  });

  it("decides who may change which account", async () => {
    await createUser({ email: "owner@example.com", name: "Owner", role: "admin", password: PASSWORD, firstAdmin: true });
    await addUser("admin@example.com", "admin");
    await addUser("admin2@example.com", "admin");
    await addUser("user@example.com");
    const may = (actor: string, target: string, change: AccountChange) =>
      assertMayChange(actor, target, change).then(() => "ok", (e: Error) => e.message);
    const all: AccountChange[] = [{ kind: "role", role: "user" }, { kind: "role", role: "admin" }, { kind: "password" }, { kind: "remove" }];

    for (const actor of ["owner@example.com", "admin@example.com"]) {
      for (const change of all) expect(await may(actor, "owner@example.com", change)).toMatch(/^Nobody can change the owner's account/);
    }
    for (const change of all) {
      expect(await may("admin@example.com", "admin2@example.com", change)).toBe("Only the owner can change admin accounts.");
      expect(await may("admin@example.com", "admin@example.com", change)).toBe("Only the owner can change admin accounts.");
      expect(await may("owner@example.com", "admin2@example.com", change)).toBe("ok");
      expect(await may("owner@example.com", "user@example.com", change)).toBe("ok");
      expect(await may("owner@example.com", "ghost@example.com", change)).toBe("No such account.");
    }
    expect(await may("admin@example.com", "user@example.com", { kind: "password" })).toBe("ok");
    expect(await may("admin@example.com", "user@example.com", { kind: "remove" })).toBe("ok");
    expect(await may("admin@example.com", "user@example.com", { kind: "role", role: "user" })).toBe("ok");
    expect(await may("admin@example.com", "user@example.com", { kind: "role", role: "admin" })).toBe("Only the owner can make someone an admin.");
    expect(await may("admin@example.com", "new@example.com", { kind: "add", role: "user" })).toBe("ok");
    expect(await may("admin@example.com", "new@example.com", { kind: "add", role: "admin" })).toBe("Only the owner can make someone an admin.");
    expect(await may("owner@example.com", "new@example.com", { kind: "add", role: "admin" })).toBe("ok");
  });
});

describe("restoreAdmin", () => {
  it("makes the restored account the owner, taking it from whoever had it", async () => {
    await createUser({ email: "intruder@example.com", name: "Intruder", role: "admin", password: PASSWORD, firstAdmin: true });
    await addUser("boss@example.com", "admin");
    expect(await getOwnerEmail()).toBe("intruder@example.com");
    expect(await restoreAdmin("boss@example.com", "recovered-pass-1")).toBe("reset");
    expect(await getOwnerEmail()).toBe("boss@example.com");
    const { users } = await collections();
    expect(await users.countDocuments({ firstAdmin: true })).toBe(1);
    // and from a deleted account's comeback too
    expect(await restoreAdmin("new-boss@example.com", "recovered-pass-1")).toBe("created");
    expect(await getOwnerEmail()).toBe("new-boss@example.com");
    expect(await users.countDocuments({ firstAdmin: true })).toBe(1);
  });

  it("unlocks, promotes and re-passwords an account, signing it out everywhere", async () => {
    await addUser("boss@example.com", "admin");
    await signIn("boss@example.com", PASSWORD);
    const oldCookie = cookieJar.get(SESSION_COOKIE)!;
    await addUser("intruder@example.com", "admin");
    await setRole("boss@example.com", "user");
    const { users } = await collections();
    await users.updateOne({ _id: "boss@example.com" }, { $set: { failedLogins: 9, lockedUntil: new Date(Date.now() + 3600_000) } });

    expect(await restoreAdmin(" Boss@Example.com ", "recovered-pass-1")).toBe("reset");
    const u = (await users.findOne({ _id: "boss@example.com" }))!;
    expect(u).toMatchObject({ role: "admin", failedLogins: 0, lockedUntil: null });
    cookieJar.set(SESSION_COOKIE, oldCookie);
    expect(await getCurrentUser()).toBeNull(); // old sessions are gone
    cookieJar.clear();
    expect(await signIn("boss@example.com", PASSWORD)).toMatch(/Wrong email or password/);
    expect(await signIn("boss@example.com", "recovered-pass-1")).toBeNull();
    expect((await getCurrentUser())?.role).toBe("admin");
  });
  it("re-creates a deleted account as an admin", async () => {
    await addUser("intruder@example.com", "admin");
    expect(await restoreAdmin("boss@example.com", "recovered-pass-1")).toBe("created");
    expect(await signIn("boss@example.com", "recovered-pass-1")).toBeNull();
    expect((await getCurrentUser())?.role).toBe("admin");
  });
  it("refuses a bad email or a short password, changing nothing", async () => {
    await addUser("boss@example.com", "admin");
    await expect(restoreAdmin("not-an-email", "recovered-pass-1")).rejects.toThrow(/valid email/);
    await expect(restoreAdmin("boss@example.com", "short")).rejects.toThrow(/at least 10/);
    expect(await signIn("boss@example.com", PASSWORD)).toBeNull();
  });
});

describe("changeOwnPassword", () => {
  it("changes the password and keeps this session", async () => {
    await addUser("ana@example.com");
    await signIn("ana@example.com", PASSWORD);
    await changeOwnPassword("ana@example.com", PASSWORD, "brand-new-pass-1");
    expect((await getCurrentUser())?.email).toBe("ana@example.com");
    cookieJar.clear();
    expect(await signIn("ana@example.com", "brand-new-pass-1")).toBeNull();
  });
  it("rejects a wrong current password and locks after repeated guesses", async () => {
    await addUser("ana@example.com");
    for (let i = 0; i < 8; i++) {
      await expect(changeOwnPassword("ana@example.com", "wrong-current", "brand-new-pass-1")).rejects.toThrow(/current password is wrong/);
    }
    await expect(changeOwnPassword("ana@example.com", PASSWORD, "brand-new-pass-1")).rejects.toThrow(/Too many failed attempts/);
  });
});
