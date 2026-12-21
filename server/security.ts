import type { Request, RequestHandler } from "express";
import { rateLimit } from "../lib/ratelimit";

/**
 * Sent with every response. vercel.json repeats them for the static files Vercel serves without Express (a test
 * keeps the two lists identical). The client is a plain Vite bundle with no inline scripts, so scripts can be held
 * to this origin; the theme script that runs before first paint is the separate file /theme.js for that reason.
 * Inline styles stay allowed because the charts (Recharts) set style attributes.
 */
export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
    "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  // Force HTTPS for two years incl. subdomains; `preload` opts into browser HSTS preload lists.
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

/** In development Vite injects an inline module script (React Fast Refresh), so the dev server relaxes script-src. */
export function securityHeaders({ dev = false } = {}): RequestHandler {
  const headers = { ...SECURITY_HEADERS };
  if (dev) headers["Content-Security-Policy"] = headers["Content-Security-Policy"].replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
  return (_req, res, next) => {
    res.set(headers);
    next();
  };
}

function clientIp(req: Request): string {
  const xff = req.get("x-forwarded-for");
  return (xff ? xff.split(",")[0]!.trim() : "") || req.get("x-real-ip") || "unknown";
}

// Per-IP limits on the abusable POST endpoints: sign-in and first-admin setup (password guessing; complements the
// per-account lockout in lib/auth) and uploads. Best-effort only, see lib/ratelimit.ts.
const RATE_LIMITS: { path: string; method: string; limit: number; windowMs: number }[] = [
  { path: "/api/auth/login", method: "POST", limit: 10, windowMs: 60_000 },
  { path: "/api/auth/setup", method: "POST", limit: 10, windowMs: 60_000 },
  { path: "/api/import", method: "POST", limit: 30, windowMs: 60_000 },
];

export const rateLimits: RequestHandler = (req, res, next) => {
  for (const r of RATE_LIMITS) {
    if (req.method === r.method && req.path === r.path) {
      const { ok, retryAfter } = rateLimit(`${r.method}:${r.path}:${clientIp(req)}`, r.limit, r.windowMs);
      if (!ok) {
        res.set("Retry-After", String(retryAfter)).status(429).json({ error: "Too many requests. Please slow down and try again shortly." });
        return;
      }
    }
  }
  next();
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Refuses state-changing requests sent by another site's page (CSRF). Browsers always send Origin on cross-site
 * POSTs and fetches; requests without one (curl, server-to-server) are left to the normal sign-in checks. The
 * session cookie is also SameSite=Lax, so this is a second layer.
 */
export const sameOrigin: RequestHandler = (req, res, next) => {
  const origin = req.get("origin");
  if (SAFE_METHODS.has(req.method) || !origin) return next();
  const host = req.get("x-forwarded-host") ?? req.get("host");
  let ok: boolean;
  try {
    ok = new URL(origin).host === host;
  } catch {
    ok = false; // not a URL, so not this site
  }
  if (ok) return next();
  res.status(403).json({ error: "Cross-site requests aren't allowed." });
};
