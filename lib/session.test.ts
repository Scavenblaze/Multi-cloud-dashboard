import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { authSecret, decodeSession, encodeSession } from "./session";

const session = { sub: "a@example.com", sv: 7, exp: Date.now() + 60_000 };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("authSecret", () => {
  it("uses AUTH_SECRET when it is long enough", () => {
    vi.stubEnv("AUTH_SECRET", "x".repeat(32));
    expect(authSecret()).toBe("x".repeat(32));
  });
  it("warns once when AUTH_SECRET is under 32 characters, but still uses it", async () => {
    vi.resetModules();
    const fresh = await import("./session");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("AUTH_SECRET", "y".repeat(20));
    expect(fresh.authSecret()).toBe("y".repeat(20));
    expect(fresh.authSecret()).toBe("y".repeat(20));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/32 characters/);
    warn.mockRestore();
  });
  it("falls back to a dev secret outside production", () => {
    vi.stubEnv("AUTH_SECRET", "short");
    expect(authSecret()).toMatch(/dev-only/);
  });
  it("has no secret in production without AUTH_SECRET", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECRET", "");
    expect(authSecret()).toBeNull();
    expect(() => encodeSession(session)).toThrow(/AUTH_SECRET/);
    expect(decodeSession("a.b")).toBeNull();
  });
});

describe("encodeSession / decodeSession", () => {
  it("round-trips a session", () => {
    expect(decodeSession(encodeSession(session))).toEqual(session);
  });
  it("rejects a tampered body", () => {
    const [, mac] = encodeSession(session).split(".");
    const forged = Buffer.from(JSON.stringify({ ...session, sub: "admin@example.com" })).toString("base64url");
    expect(decodeSession(`${forged}.${mac}`)).toBeNull();
  });
  it("rejects a token signed with another secret", () => {
    vi.stubEnv("AUTH_SECRET", "a".repeat(32));
    const token = encodeSession(session);
    vi.stubEnv("AUTH_SECRET", "b".repeat(32));
    expect(decodeSession(token)).toBeNull();
  });
  it("rejects expired sessions", () => {
    expect(decodeSession(encodeSession({ ...session, exp: Date.now() - 1 }))).toBeNull();
  });
  it("rejects malformed tokens", () => {
    for (const t of [undefined, null, "", "nodot", ".", "abc.", ".abc", "!!!.???"]) expect(decodeSession(t)).toBeNull();
  });
  it("rejects a validly signed body with the wrong shape", () => {
    const token = encodeSession({ sub: 1, sv: "x", exp: Date.now() + 1000 } as unknown as typeof session);
    expect(decodeSession(token)).toBeNull();
  });
  it("rejects a validly signed body that isn't JSON", () => {
    const body = Buffer.from("not json").toString("base64url");
    const mac = createHmac("sha256", authSecret()!).update(body).digest("base64url");
    expect(decodeSession(`${body}.${mac}`)).toBeNull();
  });
});
