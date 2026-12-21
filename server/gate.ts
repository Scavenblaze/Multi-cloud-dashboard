import type { RequestHandler } from "express";
import { collections, isDbConfigured } from "../lib/mongodb";
import { decodeSession, SESSION_COOKIE } from "../lib/session";

const TTL_MS = 10_000;

// Reachable without a session even when sign-in is required: what the sign-in page and the app shell need, and the
// cron job, which checks its own secret. Everything else under /api answers 401 until you sign in, and the React
// client sends you to /login when it gets one.
const OPEN = new Set(["/api/auth/status", "/api/auth/login", "/api/auth/logout", "/api/auth/setup", "/api/session", "/api/cron/daily", "/api/health"]);

let loginCache: { value: boolean; at: number } | null = null;
const userCache = new Map<string, { sv: number | null; at: number }>();

/** Test-only: forget the cached answers. */
export function __resetGateCache() {
  loginCache = null;
  userCache.clear();
}

// Sign-in is only enforced once an account exists, so a fresh install can't lock itself out.
async function loginRequired() {
  if (loginCache && Date.now() - loginCache.at < TTL_MS) return loginCache.value;
  const { meta, users } = await collections();
  const [doc, hasUser] = await Promise.all([meta.findOne({ _id: "settings" }), users.findOne({}, { projection: { _id: 1 } })]);
  const value = Boolean((doc?.value as { requireLogin?: boolean } | undefined)?.requireLogin) && Boolean(hasUser);
  loginCache = { value, at: Date.now() };
  return value;
}

async function validSession(token: string | undefined) {
  const s = decodeSession(token);
  if (!s) return false;
  const hit = userCache.get(s.sub);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.sv === s.sv;
  const { users } = await collections();
  const u = await users.findOne({ _id: s.sub }, { projection: { sessionVersion: 1 } });
  userCache.set(s.sub, { sv: u?.sessionVersion ?? null, at: Date.now() });
  return u?.sessionVersion === s.sv;
}

/**
 * When Settings → "Require sign-in" is on, every API route outside {@link OPEN} needs a valid session. Both answers
 * are cached for 10 seconds per server instance, so most requests skip the database. Fails closed with 503.
 */
export const signInGate: RequestHandler = async (req, res, next) => {
  if (!req.path.startsWith("/api/") || OPEN.has(req.path) || !isDbConfigured()) return next();
  try {
    if (!(await loginRequired())) return next();
    if (await validSession((req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE])) return next();
  } catch (err) {
    console.error("[gate] auth check failed", err);
    res.status(503).json({ error: "Sign-in check failed. Try again shortly." });
    return;
  }
  res.status(401).json({ error: "Sign in first." });
};
