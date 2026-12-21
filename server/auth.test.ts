import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionCookieFrom, sessionFor, setupApi } from "@/test/api.test";
import { TEST_PASSWORD } from "@/test/fixtures.test";
import { createUser } from "@/lib/auth";
import { collections } from "@/lib/mongodb";
import { saveSettings } from "@/lib/settings";
import { loadSampleData } from "@/lib/demo";
import { decodeSession, SESSION_COOKIE } from "@/lib/session";

const { api } = setupApi();
afterEach(() => vi.unstubAllEnvs());

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const post = (path: string, fields: Record<string, string>) => api().post(path).type("form").send(form(fields));

describe("POST /api/auth/login", () => {
  beforeEach(() => createUser({ email: "ana@example.com", name: "Ana", role: "user", password: TEST_PASSWORD }));

  const signInWith = (next?: string) => post("/api/auth/login", { email: "ana@example.com", password: TEST_PASSWORD, ...(next === undefined ? {} : { next }) });

  it("answers 401 with the reason for a wrong password, and sets no cookie", async () => {
    const res = await post("/api/auth/login", { email: "ana@example.com", password: "nope-nope-nope" });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Wrong email or password." });
    expect(sessionCookieFrom(res)).toBeNull();
  });

  it("sets an httpOnly, SameSite=Lax session cookie and says where to go", async () => {
    const res = await signInWith("/budgets?x=1#top");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ redirect: "/budgets?x=1#top" });
    const header = (res.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Lax/i);
    expect(header).toMatch(/Path=\//);
    expect(header).not.toMatch(/Secure/i); // only in production
    expect(decodeSession(sessionCookieFrom(res)!.split("=")[1])?.sub).toBe("ana@example.com");
    expect((await signInWith("settings")).body).toEqual({ redirect: "/settings" });
    expect((await signInWith()).body).toEqual({ redirect: "/" });
  });

  it("marks the cookie Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECRET", "x".repeat(32));
    const res = await signInWith();
    expect((res.headers["set-cookie"] as unknown as string[]).join()).toMatch(/Secure/);
  });

  it.each(["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "https://evil.example/x", "javascript:alert(1)", "http://[::1"])(
    "goes home instead of to %j",
    async (next) => {
      expect((await signInWith(next)).body).toEqual({ redirect: "/" });
    },
  );

  it("takes JSON as well as a form", async () => {
    const res = await api().post("/api/auth/login").send({ email: "ana@example.com", password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    expect(sessionCookieFrom(res)).not.toBeNull();
  });
});

describe("POST /api/auth/logout", () => {
  it("clears the session cookie", async () => {
    const { cookie } = await sessionFor("user");
    const res = await api().post("/api/auth/logout").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ redirect: "/" });
    expect((res.headers["set-cookie"] as unknown as string[]).join()).toMatch(new RegExp(`${SESSION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`));
  });
});

describe("POST /api/auth/setup", () => {
  const setup = (fields: Partial<Record<"code" | "email" | "name" | "password", string>>) =>
    post("/api/auth/setup", { code: "", email: "root@example.com", name: "Root", password: TEST_PASSWORD, ...fields });

  it("creates the first admin as the owner, signs them in and opens Settings", async () => {
    const res = await setup({});
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ redirect: "/settings" });
    const me = await api().get("/api/session").set("Cookie", sessionCookieFrom(res)!);
    expect(me.body.user).toEqual({ email: "root@example.com", name: "Root", role: "admin" });
    expect((await (await collections()).users.findOne({ _id: "root@example.com" }))?.firstAdmin).toBe(true);
  });

  it("checks the setup code when one is set", async () => {
    vi.stubEnv("SETUP_CODE", "abc123");
    for (const code of ["abc12", "abc1234"]) {
      const res = await setup({ code });
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "That setup code is wrong." });
    }
    expect((await setup({ code: " abc123 " })).status).toBe(201);
  });

  it("requires a setup code in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await setup({});
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: "Set SETUP_CODE in the Vercel project first, then redeploy." });
    vi.stubEnv("SETUP_CODE", "abc123");
    expect((await setup({ code: "" })).body).toEqual({ error: "That setup code is wrong." });
  });

  it.each([
    [{ email: "nope" }, "Enter a valid email address."],
    [{ name: "  " }, "Enter your name."],
    [{ password: "short" }, "Passwords need at least 10 characters."],
  ])("rejects %o", async (fields, error) => {
    const res = await setup(fields);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error });
    expect(await (await collections()).users.countDocuments()).toBe(0);
  });

  it("refuses once an admin exists", async () => {
    await createUser({ email: "first@example.com", name: "First", role: "admin", password: TEST_PASSWORD });
    const res = await setup({});
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "An admin account already exists. Sign in instead." });
  });
});

describe("GET /api/auth/status", () => {
  it("asks for the first admin on a fresh install", async () => {
    const res = await api().get("/api/auth/status");
    expect(res.body).toEqual({ db: true, authReady: true, user: null, needsSetup: true, needsCode: false });
    vi.stubEnv("SETUP_CODE", "abc123");
    expect((await api().get("/api/auth/status")).body.needsCode).toBe(true);
  });

  it("shows sign-in once an account exists, and who is signed in", async () => {
    const { cookie, email } = await sessionFor("user");
    expect((await api().get("/api/auth/status")).body).toMatchObject({ needsSetup: false, user: null });
    expect((await api().get("/api/auth/status").set("Cookie", cookie)).body.user).toMatchObject({ email, role: "user" });
  });

  it("explains a missing database or AUTH_SECRET", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await api().get("/api/auth/status")).body).toEqual({ db: true, authReady: false, user: null, needsSetup: false, needsCode: false });
    vi.unstubAllEnvs();
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      expect((await api().get("/api/auth/status")).body).toMatchObject({ db: false, authReady: true });
    } finally {
      process.env.MONGODB_URI = saved;
    }
  });
});

describe("GET /api/session", () => {
  it("gives signed-out visitors the counts while sign-in is optional", async () => {
    await loadSampleData();
    const res = await api().get("/api/session");
    expect(res.body.user).toBeNull();
    expect(res.body.canSignIn).toBe(true);
    expect(res.body.counts).toMatchObject({ spikes: expect.any(Number), budgets: expect.any(Number), recs: expect.any(Number), emailOn: false });
    expect(res.body.counts.dataThrough).toMatch(/^\d{1,2} \w{3} \d{4}$/);
  });

  it("hides the counts from signed-out visitors when sign-in is required", async () => {
    await loadSampleData();
    const { cookie } = await sessionFor("user");
    await saveSettings({ requireLogin: true });
    const out = await api().get("/api/session");
    expect(out.status).toBe(200); // the shell must still render, to offer Sign in
    expect(out.body).toEqual({ user: null, canSignIn: true, counts: null });
    expect((await api().get("/api/session").set("Cookie", cookie)).body.counts).not.toBeNull();
  });

  it("has no counts before any data is loaded", async () => {
    expect((await api().get("/api/session")).body).toEqual({ user: null, canSignIn: true, counts: null });
  });

  it("still answers without a database, or when the database fails", async () => {
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      expect((await api().get("/api/session")).body).toEqual({ user: null, canSignIn: false, counts: null });
    } finally {
      process.env.MONGODB_URI = saved;
    }
    const mongodb = await import("@/lib/mongodb");
    const spy = vi.spyOn(mongodb, "collections").mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await api().get("/api/session");
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ user: null, canSignIn: false, counts: null });
    } finally {
      spy.mockRestore();
      vi.restoreAllMocks();
    }
  });
});
