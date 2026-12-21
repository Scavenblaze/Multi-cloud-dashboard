import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { sessionFor, setupApi } from "@/test/api.test";
import { setPassword } from "@/lib/auth";
import { saveSettings } from "@/lib/settings";
import { encodeSession, SESSION_COOKIE } from "@/lib/session";
import { createApp } from "./app";
import { SECURITY_HEADERS } from "./security";
import { __resetGateCache } from "./gate";

const { app, api } = setupApi();
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const passes = (res: { status: number }) => res.status !== 401 && res.status !== 503;

describe("sign-in gate", () => {
  it("lets everything through when no database is configured", async () => {
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      const res = await api().get("/api/budgets");
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ guard: "setup" });
    } finally {
      process.env.MONGODB_URI = saved;
    }
  });

  it("lets everyone through while sign-in isn't required", async () => {
    await sessionFor("admin");
    expect(passes(await api().get("/api/settings"))).toBe(true);
    expect(passes(await api().get("/api/sample/aws"))).toBe(true);
  });

  it("lets everyone through when sign-in is required but no account exists yet", async () => {
    await saveSettings({ requireLogin: true });
    expect(passes(await api().get("/api/budgets"))).toBe(true);
  });

  describe("when sign-in is required", () => {
    let cookie: string;
    beforeEach(async () => {
      cookie = (await sessionFor("admin")).cookie;
      await saveSettings({ requireLogin: true });
    });

    it("answers API calls from signed-out visitors with 401", async () => {
      for (const path of ["/api/overview", "/api/budgets?days=7", "/api/settings", "/api/sample/aws", "/api/import", "/api/nope"]) {
        const res = await api().get(path);
        expect(res.status, path).toBe(401);
        expect(res.body).toEqual({ error: "Sign in first." });
      }
      expect((await api().post("/api/budgets").send({ name: "x" })).status).toBe(401);
    });

    it("keeps what the sign-in page and the app shell need open, and the cron job (which has its own secret)", async () => {
      for (const path of ["/api/auth/status", "/api/session", "/api/health", "/api/cron/daily"]) expect(passes(await api().get(path)), path).toBe(true);
      expect((await api().post("/api/auth/login").send({ email: "x@example.com", password: "whatever-pass" })).status).toBe(401); // the login's own answer
      expect((await api().post("/api/auth/login").send({ email: "x@example.com", password: "whatever-pass" })).body).toEqual({ error: "Wrong email or password." });
      expect(passes(await api().post("/api/auth/logout"))).toBe(true);
    });

    it("never gates the React client's files", async () => {
      const withClient = createApp({ serveClient: (a) => void a.get("/{*path}", (_req, res) => void res.send("<!doctype html>")) });
      expect((await request(withClient).get("/budgets")).status).toBe(200);
    });

    it("lets a valid session through", async () => {
      expect((await api().get("/api/settings").set("Cookie", cookie)).status).toBe(200);
      expect((await api().get("/api/sample/aws").set("Cookie", cookie)).status).toBe(200);
    });

    it("refuses forged, expired and outdated sessions", async () => {
      const as = (token: string) => api().get("/api/settings").set("Cookie", `${SESSION_COOKIE}=${token}`);
      expect((await as("forged.token")).status).toBe(401);
      expect((await as(encodeSession({ sub: "admin@example.com", sv: 1, exp: Date.now() - 1 }))).status).toBe(401);
      expect((await as(encodeSession({ sub: "ghost@example.com", sv: 1, exp: Date.now() + 60_000 }))).status).toBe(401);
    });

    it("refuses a session once the password has changed", async () => {
      const email = JSON.parse(Buffer.from(cookie.split("=")[1].split(".")[0], "base64url").toString()).sub as string;
      await setPassword(email, "new-password-123");
      expect((await api().get("/api/settings").set("Cookie", cookie)).status).toBe(401);
    });

    it("answers 503 when it can't check", async () => {
      __resetGateCache();
      const mongodb = await import("@/lib/mongodb");
      vi.spyOn(mongodb, "collections").mockRejectedValue(new Error("down"));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await api().get("/api/budgets");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "Sign-in check failed. Try again shortly." });
    });
  });

  it("caches the sign-in setting and session checks for 10 seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { cookie, email } = await sessionFor("admin");
    expect(passes(await api().get("/api/budgets"))).toBe(true);
    await saveSettings({ requireLogin: true });
    expect(passes(await api().get("/api/budgets"))).toBe(true);
    vi.advanceTimersByTime(11_000);
    expect((await api().get("/api/budgets")).status).toBe(401);

    expect(passes(await api().get("/api/budgets").set("Cookie", cookie))).toBe(true);
    await setPassword(email, "new-password-123");
    expect(passes(await api().get("/api/budgets").set("Cookie", cookie))).toBe(true);
    vi.advanceTimersByTime(11_000);
    expect((await api().get("/api/budgets").set("Cookie", cookie)).status).toBe(401);
  });
});

describe("rate limits", () => {
  const login = (headers: Record<string, string>) => api().post("/api/auth/login").set(headers).send({ email: "x@example.com", password: "p" });

  it("allows 10 sign-in posts a minute per IP, then answers 429 with Retry-After", async () => {
    const ip = { "x-forwarded-for": "203.0.113.5, 10.0.0.1" };
    for (let i = 0; i < 10; i++) expect((await login(ip)).status).not.toBe(429);
    const blocked = await login(ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: "Too many requests. Please slow down and try again shortly." });
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    // keyed on the first forwarded address, so another client (or a GET) isn't affected
    expect((await login({ "x-forwarded-for": "203.0.113.6, 10.0.0.1" })).status).not.toBe(429);
    expect((await api().get("/api/auth/status").set(ip)).status).toBe(200);
  });

  it("limits first-admin setup the same way, separately from sign-in", async () => {
    const ip = { "x-real-ip": "198.51.100.20" };
    for (let i = 0; i < 10; i++) await api().post("/api/auth/setup").set(ip).send({});
    expect((await api().post("/api/auth/setup").set(ip).send({})).status).toBe(429);
    expect((await login(ip)).status).not.toBe(429);
  });

  it("falls back to x-real-ip, and limits uploads at 30 a minute", async () => {
    const ip = { "x-real-ip": "198.51.100.9" };
    for (let i = 0; i < 30; i++) expect((await api().post("/api/import").set(ip)).status).not.toBe(429);
    expect((await api().post("/api/import").set(ip)).status).toBe(429);
    expect((await api().post("/api/import").set({ "x-real-ip": "198.51.100.10" })).status).not.toBe(429);
  });

  it("counts requests with no address header together", async () => {
    for (let i = 0; i < 10; i++) expect((await login({})).status).not.toBe(429);
    expect((await login({})).status).toBe(429);
    expect((await login({ "x-real-ip": "198.51.100.11" })).status).not.toBe(429);
  });

  it("starts counting again after the minute is up", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ip = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < 11; i++) await login(ip);
    expect((await login(ip)).status).toBe(429);
    vi.advanceTimersByTime(60_001);
    expect((await login(ip)).status).not.toBe(429);
  });
});

describe("same-origin check", () => {
  it("refuses changes sent from another site's page", async () => {
    const { cookie } = await sessionFor("admin");
    for (const origin of ["https://evil.example", "not a url"]) {
      const res = await api().post("/api/budgets").set({ Cookie: cookie, Origin: origin }).send({ name: "x", monthlyLimit: 1 });
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "Cross-site requests aren't allowed." });
    }
  });

  it("allows same-origin requests, including behind a proxy, requests without an Origin, and reads", async () => {
    const { cookie } = await sessionFor("admin");
    const post = (headers: Record<string, string>) => api().post("/api/budgets").set({ Cookie: cookie, ...headers }).send({ name: "x", monthlyLimit: 1 });
    expect((await post({ Host: "dash.local:3000", Origin: "http://dash.local:3000" })).status).toBe(201);
    expect((await post({ Host: "dash.local:3000", Origin: "http://dash.local:4000" })).status).toBe(403); // another port is another site
    expect((await post({ Origin: "https://dash.example.com", "X-Forwarded-Host": "dash.example.com" })).status).toBe(201);
    expect((await post({})).status).toBe(201);
    expect((await api().get("/api/health").set("Origin", "https://evil.example")).status).toBe(200);
  });
});

describe("headers", () => {
  it("sends the security headers on every response, without X-Powered-By", async () => {
    for (const path of ["/api/health", "/api/nope"]) {
      const res = await api().get(path);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(res.headers[name.toLowerCase()], name).toBe(value);
      expect(res.headers["x-powered-by"]).toBeUndefined();
    }
    expect(SECURITY_HEADERS["Content-Security-Policy"]).toContain("script-src 'self';");
    expect(SECURITY_HEADERS["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
  });

  it("relaxes only script-src, and only for the development server", async () => {
    const res = await request(createApp({ dev: true })).get("/api/health");
    expect(res.headers["content-security-policy"]).toBe(SECURITY_HEADERS["Content-Security-Policy"].replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"));
  });

  it("matches the list vercel.json applies to the static files", () => {
    const config = JSON.parse(readFileSync("vercel.json", "utf8")) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    const all = config.headers.find((h) => h.source === "/(.*)")!;
    expect(Object.fromEntries(all.headers.map((h) => [h.key, h.value]))).toEqual(SECURITY_HEADERS);
  });

  it("never lets API answers be cached, including the early refusals", async () => {
    expect((await api().get("/api/health")).headers["cache-control"]).toBe("no-store");
    expect((await api().get("/api/nope")).headers["cache-control"]).toBe("no-store");
    const crossSite = await api().post("/api/budgets").set("Origin", "https://evil.example").send({});
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers["cache-control"]).toBe("no-store");
    const ip = { "x-forwarded-for": "203.0.113.77" };
    for (let i = 0; i < 10; i++) await api().post("/api/auth/login").set(ip).send({});
    const limited = await api().post("/api/auth/login").set(ip).send({});
    expect(limited.status).toBe(429);
    expect(limited.headers["cache-control"]).toBe("no-store");
    await sessionFor("admin"); // the gate applies once an admin exists
    await saveSettings({ requireLogin: true });
    __resetGateCache();
    const gated = await api().get("/api/overview");
    expect(gated.status).toBe(401);
    expect(gated.headers["cache-control"]).toBe("no-store");
  });
});

describe("API basics", () => {
  it("answers a health check", async () => {
    expect((await api().get("/api/health")).body).toEqual({ ok: true });
  });

  it("answers unknown API paths with JSON 404", async () => {
    const res = await api().post("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not found." });
  });

  it("explains bodies it can't read", async () => {
    const { cookie } = await sessionFor("admin");
    const bad = await api().post("/api/budgets").set("Cookie", cookie).set("Content-Type", "application/json").send("{not json");
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: "The request body couldn't be read." });
    const big = await api().post("/api/budgets").set("Cookie", cookie).send({ name: "x".repeat(200_000) });
    expect(big.status).toBe(413);
    expect(big.body).toEqual({ error: "That request is too large." });
  });

  it("sends dates in a shape the client turns back into Dates", async () => {
    const { cookie } = await sessionFor("admin");
    await api().post("/api/data/sample").set("Cookie", cookie);
    const res = await api().get("/api/budgets").set("Cookie", cookie);
    expect(res.body.anchor).toEqual({ $date: expect.stringMatching(/^\d{4}-\d\d-\d\dT00:00:00\.000Z$/) });
  });

  it("is exported without listening, for supertest and for Vercel", async () => {
    expect(typeof app).toBe("function");
    const vercel = (await import("@/api/index")).default;
    expect((await request(vercel).get("/api/health")).body).toEqual({ ok: true });
  });
});
