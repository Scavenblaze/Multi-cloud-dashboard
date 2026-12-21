import { beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "@/server/app";
import { __resetGateCache } from "@/server/gate";
import { createUser } from "@/lib/auth";
import { __resetRateLimit } from "@/lib/ratelimit";
import { encodeSession, SESSION_COOKIE } from "@/lib/session";
import type { Role } from "@/lib/types";
import { setupTestDb } from "./db.test";
import { cookieJar } from "./request-mocks.test";
import { TEST_PASSWORD } from "./fixtures.test";

/**
 * A fresh database emptied before each test, plus the Express app to send requests to with supertest. Rate-limit
 * counters and the sign-in gate's 10-second cache are reset too, so tests don't leak into each other.
 */
export function setupApi() {
  setupTestDb({ resetEach: true });
  beforeEach(() => {
    __resetRateLimit();
    __resetGateCache();
    cookieJar.clear();
  });
  const app = createApp();
  return { app, api: () => request(app) };
}

let seq = 0;

/** Creates an account and returns its email and a Cookie header carrying a valid session for it. */
export async function sessionFor(role: Role, opts: { email?: string; firstAdmin?: true } = {}) {
  const email = opts.email ?? `${role}-${++seq}@example.com`;
  const doc = await createUser({ email, name: role === "admin" ? "Admin" : "Viewer", role, password: TEST_PASSWORD, ...(opts.firstAdmin ? { firstAdmin: true } : {}) });
  const cookie = `${SESSION_COOKIE}=${encodeSession({ sub: email, sv: doc.sessionVersion, exp: Date.now() + 3_600_000 })}`;
  return { email, cookie };
}

/** The session cookie a response set, as a Cookie header value (or null if it set none). */
export function sessionCookieFrom(res: { headers: Record<string, unknown> }) {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? (raw as string[]) : raw ? [String(raw)] : [];
  const hit = list.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  return hit ? hit.split(";")[0] : null;
}
