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
- **Access control**: every mutating server action requires an admin/user; `/api/import` is admin-gated with a cross-site (Origin) check; the cron route is fail-closed on `CRON_SECRET`.
- **Rate limiting**: best-effort per-IP limits on `POST /login` and `POST /api/import` (`lib/ratelimit.ts`). This is in-process and **per serverless instance**, so it blunts bursts but is not a hard global guarantee — pair it with the Vercel WAF for durable limits.
- **Headers** (`next.config.ts`): HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and a CSP with `frame-ancestors 'none'`, `object-src 'none'`, `base-uri`/`form-action 'self'`, and same-origin `img`/`font`/`style`/`connect` sources.
- **Email**: all interpolated values are HTML-escaped and mail headers are stripped of control characters, so alert content can't inject markup or headers.

### Why there is no `script-src` nonce

A strict `script-src` needs a per-request nonce, which Next.js only supports under **fully dynamic rendering**. This app uses `cacheComponents` / partial prerendering, which the Next.js CSP guide documents as **incompatible** with nonce-based CSP (it would disable static optimization and CDN caching app-wide). We therefore restrict every *non-script* resource to same-origin and rely on React's automatic escaping (and the email escaping above) against XSS, rather than regressing the rendering model for a marginal gain.

### On "post-quantum" credential encryption

There is no in-repo credential store to encrypt, and the cryptography in use is not a post-quantum concern: passwords are **hashed** (scrypt, one-way, not encryption), session cookies are signed with **HMAC-SHA256** (a symmetric MAC that remains secure against quantum attackers — Grover's algorithm only halves the effective key length), and TLS/transport (where post-quantum key exchange applies) is terminated at Vercel's edge. The valuable hardening here is secret **hygiene** — scanning, least privilege, and rotation — which is what this policy covers.
