import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/test/db.test";
import { cookieJar } from "@/test/next-mocks.test";
import { signInAs } from "@/test/fixtures.test";
import { setPassword } from "@/lib/auth";
import { saveSettings } from "@/lib/settings";
import { encodeSession, SESSION_COOKIE } from "@/lib/session";

setupTestDb({ resetEach: true });

// proxy.ts caches its answers for 10 s, so each test loads a fresh copy.
async function loadProxy() {
  vi.resetModules();
  return (await import("./proxy")).proxy;
}

const request = (path: string, token?: string) =>
  new NextRequest(`http://localhost${path}`, { headers: token ? { cookie: `${SESSION_COOKIE}=${token}` } : {} });

const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";
const redirectTarget = (res: Response) => {
  const loc = res.headers.get("location");
  return loc ? new URL(loc).pathname + new URL(loc).search : null;
};

async function adminSession() {
  await signInAs("admin");
  return cookieJar.get(SESSION_COOKIE)!;
}

beforeEach(() => cookieJar.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("proxy", () => {
  it("lets everything through when no database is configured", async () => {
    const proxy = await loadProxy();
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      expect(passes(await proxy(request("/budgets")))).toBe(true);
    } finally {
      process.env.MONGODB_URI = saved;
    }
  });

  it("lets everyone through while sign-in isn't required", async () => {
    await adminSession();
    const proxy = await loadProxy();
    expect(passes(await proxy(request("/settings")))).toBe(true);
    expect(passes(await proxy(request("/api/sample/aws")))).toBe(true);
  });

  it("lets everyone through when sign-in is required but no account exists yet", async () => {
    await saveSettings({ requireLogin: true });
    const proxy = await loadProxy();
    expect(passes(await proxy(request("/budgets")))).toBe(true);
  });

  describe("when sign-in is required", () => {
    let token: string;
    beforeEach(async () => {
      token = await adminSession();
      await saveSettings({ requireLogin: true });
    });

    it("sends signed-out visitors to the sign-in page, remembering where they were going", async () => {
      const proxy = await loadProxy();
      const res = await proxy(request("/budgets?days=7"));
      expect(res.status).toBe(307);
      expect(redirectTarget(res)).toBe(`/login?next=${encodeURIComponent("/budgets?days=7")}`);
      expect(redirectTarget(await proxy(request("/")))).toBe("/login");
    });

    it("always lets the sign-in page through", async () => {
      const proxy = await loadProxy();
      expect(passes(await proxy(request("/login")))).toBe(true);
    });

    it("answers API calls with 401 instead of a redirect", async () => {
      const proxy = await loadProxy();
      const res = await proxy(request("/api/import"));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Sign in first." });
    });

    it("lets a valid session through", async () => {
      const proxy = await loadProxy();
      expect(passes(await proxy(request("/settings", token)))).toBe(true);
      expect(passes(await proxy(request("/api/sample/aws", token)))).toBe(true);
    });

    it("refuses forged, expired and outdated sessions", async () => {
      const proxy = await loadProxy();
      expect(redirectTarget(await proxy(request("/settings", "forged.token")))).toMatch(/^\/login/);
      const expired = encodeSession({ sub: "admin@example.com", sv: 1, exp: Date.now() - 1 });
      expect(redirectTarget(await proxy(request("/settings", expired)))).toMatch(/^\/login/);
      const ghost = encodeSession({ sub: "ghost@example.com", sv: 1, exp: Date.now() + 60_000 });
      expect(redirectTarget(await proxy(request("/settings", ghost)))).toMatch(/^\/login/);
    });

    it("refuses a session once the password has changed", async () => {
      const email = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString()).sub as string;
      await setPassword(email, "new-password-123");
      const proxy = await loadProxy();
      expect(redirectTarget(await proxy(request("/settings", token)))).toMatch(/^\/login/);
    });

    it("answers 503 when it can't check", async () => {
      vi.resetModules();
      const mongodb = await import("@/lib/mongodb");
      vi.spyOn(mongodb, "collections").mockRejectedValue(new Error("down"));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { proxy } = await import("./proxy");
      const res = await proxy(request("/budgets"));
      expect(res.status).toBe(503);
    });
  });

  it("caches the sign-in setting and session checks for 10 seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const token = await adminSession();
    const proxy = await loadProxy();
    expect(passes(await proxy(request("/budgets")))).toBe(true);
    await saveSettings({ requireLogin: true });
    expect(passes(await proxy(request("/budgets")))).toBe(true);
    vi.advanceTimersByTime(11_000);
    expect(redirectTarget(await proxy(request("/budgets")))).toMatch(/^\/login/);

    expect(passes(await proxy(request("/budgets", token)))).toBe(true);
    const email = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString()).sub as string;
    await setPassword(email, "new-password-123");
    expect(passes(await proxy(request("/budgets", token)))).toBe(true);
    vi.advanceTimersByTime(11_000);
    expect(redirectTarget(await proxy(request("/budgets", token)))).toMatch(/^\/login/);
  });
});

describe("proxy matcher", () => {
  it("runs on pages and APIs, but not on the cron job, static assets or /.well-known/", async () => {
    const { config } = await import("./proxy");
    const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url });
    for (const url of ["/", "/settings", "/login", "/api/import", "/api/sample/aws", "/well-known-ish"]) expect(runs(url), url).toBe(true);
    for (const url of ["/api/cron/daily", "/.well-known/security.txt", "/_next/static/chunk.js", "/favicon.ico"]) expect(runs(url), url).toBe(false);
  });
});

describe("proxy rate limits", () => {
  const post = (path: string, headers: Record<string, string>) => new NextRequest(`http://localhost${path}`, { method: "POST", headers });

  it("allows 10 sign-in posts a minute per IP, then answers 429 with Retry-After", async () => {
    const proxy = await loadProxy();
    const ip = { "x-forwarded-for": "203.0.113.5, 10.0.0.1" };
    for (let i = 0; i < 10; i++) expect((await proxy(post("/login", ip))).status).not.toBe(429);
    const blocked = await proxy(post("/login", ip));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    // keyed on the first forwarded address, so another client (or a GET) isn't affected
    expect((await proxy(post("/login", { "x-forwarded-for": "203.0.113.6, 10.0.0.1" }))).status).not.toBe(429);
    expect(passes(await proxy(request("/login")))).toBe(true);
  });

  it("falls back to x-real-ip, and limits uploads at 30 a minute", async () => {
    const proxy = await loadProxy();
    const ip = { "x-real-ip": "198.51.100.9" };
    for (let i = 0; i < 30; i++) expect((await proxy(post("/api/import", ip))).status).not.toBe(429);
    expect((await proxy(post("/api/import", ip))).status).toBe(429);
    expect((await proxy(post("/api/import", { "x-real-ip": "198.51.100.10" }))).status).not.toBe(429);
  });

  it("counts requests with no address header together", async () => {
    const proxy = await loadProxy();
    for (let i = 0; i < 10; i++) expect((await proxy(post("/login", {}))).status).not.toBe(429);
    expect((await proxy(post("/login", {}))).status).toBe(429);
    expect((await proxy(post("/login", { "x-real-ip": "198.51.100.11" }))).status).not.toBe(429);
  });

  it("starts counting again after the minute is up", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const proxy = await loadProxy();
    const ip = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < 11; i++) await proxy(post("/login", ip));
    expect((await proxy(post("/login", ip))).status).toBe(429);
    vi.advanceTimersByTime(60_001);
    expect((await proxy(post("/login", ip))).status).not.toBe(429);
  });
});
