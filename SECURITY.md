# Security policy

## Reporting a vulnerability

Please report security issues **privately**, not in a public issue or pull request:

- Open a private advisory: **Security → Advisories → Report a vulnerability** on the repository, or
- https://github.com/scavenblaze/multi-cloud-dashboard/security/advisories/new

Include steps to reproduce and the impact you observed. We aim to acknowledge within a few days. Please don't include real credentials, connection strings or live billing data in a report.

## Secret management

All secrets are **environment variables** — never committed to the repo. `.env*` is git-ignored (except `.env.example`, which holds placeholders only), and CI runs secret scanning (gitleaks) on every push and pull request.

| Secret | Where | Notes |
| --- | --- | --- |
| `MONGODB_URI` | Vercel env | Use a **least-privilege** database user (`readWrite` on the one app database — not an admin/root user). |
| `AUTH_SECRET` | Vercel env | Signs session cookies (HMAC-SHA256). Use a **32+ character** random string: `openssl rand -hex 32`. 16 is the hard minimum; the app logs a warning below 32. |
| `CRON_SECRET` | Vercel env | Authorizes the scheduled alert run. `openssl rand -hex 24`. |
| `RESEND_API_KEY` | Vercel env | Email delivery. Scope to sending only. |

### Rotation

- Rotate `AUTH_SECRET` if you suspect session-cookie compromise. Rotating it invalidates **all** existing sessions (every cookie fails signature verification), so everyone signs in again.
- Rotate `CRON_SECRET` and `RESEND_API_KEY` periodically and on staff changes.
- Rotate the MongoDB user password via Atlas; update `MONGODB_URI` in Vercel.
- Scope env vars per-environment in Vercel (don't share production secrets into Preview).

## Platform hardening (operator checklist)

These live in the provider dashboards, not in this repo:

- **Vercel**: enable Deployment Protection (Passport/password) on Preview + Production; add WAF rate-limit rules and keep Attack Challenge Mode available; consider BotID on `/login` and `/api/import`.
- **MongoDB Atlas**: least-privilege user (above), restrict Network Access to Vercel egress (or PrivateLink) rather than `0.0.0.0/0`, enable alerts.
- **GitHub**: branch protection on `main` with required CI checks and review; enable secret scanning **push protection** and Dependabot alerts.

## What the app does in-repo

- **Sessions**: HMAC-SHA256 signed cookies, `httpOnly` + `sameSite=lax` + `secure` (prod), constant-time comparison, and per-user `sessionVersion` revocation (a password change signs the user out everywhere).
- **Passwords**: `scrypt` with a per-user salt; constant-time verification; dummy-hash on unknown email (anti-enumeration); account lockout after repeated failures.
- **Access control**: every Express route that changes data checks the signed-in role on the server (admin for settings, data, budgets and accounts); every non-GET request with a cross-site `Origin` is refused (`server/security.ts`); when sign-in is required, the API answers 401 without a session (`server/gate.ts`); the cron route is fail-closed on `CRON_SECRET`.
- **Rate limiting**: best-effort per-IP limits on `POST /api/auth/login`, `POST /api/auth/setup` and `POST /api/import` (`lib/ratelimit.ts`, applied in `server/security.ts`). This is in-process and **per serverless instance**, so it blunts bursts but is not a hard global guarantee — pair it with the Vercel WAF for durable limits.
- **Headers** (`server/security.ts`, repeated in `vercel.json` for the static files; a test keeps them identical): HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and a strict CSP: `script-src 'self'` with no inline scripts, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri`/`form-action 'self'`, and same-origin `img`/`font`/`connect` sources.
- **Email**: all interpolated values are HTML-escaped and mail headers are stripped of control characters, so alert content can't inject markup or headers.

### Content-Security-Policy

The React client is a static Vite bundle, so the CSP holds scripts to this origin (`script-src 'self'`) without nonces: the build has no inline scripts, and the theme script that runs before first paint is the separate file `public/theme.js`. Inline *styles* stay allowed because the charts (Recharts) set `style` attributes. In local development only, `script-src` also allows `'unsafe-inline'` for Vite's hot-reload script. The browser tests fail on any console error, which includes a CSP violation.

### On "post-quantum" credential encryption

There is no in-repo credential store to encrypt, and the cryptography in use is not a post-quantum concern: passwords are **hashed** (scrypt, one-way, not encryption), session cookies are signed with **HMAC-SHA256** (a symmetric MAC that remains secure against quantum attackers — Grover's algorithm only halves the effective key length), and TLS/transport (where post-quantum key exchange applies) is terminated at Vercel's edge. The valuable hardening here is secret **hygiene** — scanning, least privilege, and rotation — which is what this policy covers.
