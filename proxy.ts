import { NextResponse, type NextRequest } from "next/server";
import { collections, isDbConfigured } from "@/lib/mongodb";
import { decodeSession, SESSION_COOKIE } from "@/lib/session";
import { rateLimit } from "@/lib/ratelimit";

const TTL_MS = 10_000;

// Per-IP limits on the two abusable POST endpoints: sign-in (brute force; complements the
// per-account lockout in lib/auth) and uploads. Best-effort only — see lib/ratelimit.ts.
const RATE_LIMITS: { path: string; method: string; limit: number; windowMs: number }[] = [
  { path: "/login", method: "POST", limit: 10, windowMs: 60_000 },
  { path: "/api/import", method: "POST", limit: 30, windowMs: 60_000 },
];

function clientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  return (xff ? xff.split(",")[0]!.trim() : "") || req.headers.get("x-real-ip") || "unknown";
}

function enforceRateLimit(req: NextRequest): NextResponse | null {
  const { pathname } = req.nextUrl;
  for (const r of RATE_LIMITS) {
    if (req.method === r.method && pathname === r.path) {
      const { ok, retryAfter } = rateLimit(`${r.method}:${r.path}:${clientIp(req)}`, r.limit, r.windowMs);
      if (!ok) {
        return NextResponse.json(
          { error: "Too many requests. Please slow down and try again shortly." },
          { status: 429, headers: { "retry-after": String(retryAfter) } },
        );
      }
    }
  }
  return null;
}
let loginCache: { value: boolean; at: number } | null = null;
const userCache = new Map<string, { sv: number | null; at: number }>();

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

// When sign-in is required, every page and API route except /login, the cron job and /.well-known/ (security.txt) needs a valid session.
export async function proxy(req: NextRequest) {
  const limited = enforceRateLimit(req);
  if (limited) return limited;
  if (!isDbConfigured() || req.nextUrl.pathname === "/login") return NextResponse.next();
  try {
    if (!(await loginRequired())) return NextResponse.next();
    if (await validSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  } catch (err) {
    console.error("[proxy] auth check failed", err);
    return new NextResponse("Sign-in check failed. Try again shortly.", { status: 503 });
  }
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  const next = req.nextUrl.pathname + req.nextUrl.search;
  if (next !== "/") url.searchParams.set("next", next);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/cron|_next/static|_next/image|favicon.ico|\\.well-known/).*)"],
};
