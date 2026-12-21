# Cloud Costs: a multi-cloud spend dashboard

**See what AWS, Google Cloud and Azure are costing you in one place, catch spikes before the invoice does, and find money you're wasting.**

[![CI](https://github.com/Scavenblaze/Multi-cloud-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/Scavenblaze/Multi-cloud-dashboard/actions/workflows/ci.yml)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47a248?logo=mongodb)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express)
![React](https://img.shields.io/badge/React-19-149eca?logo=react)
![Node.js](https://img.shields.io/badge/Node.js-26-5fa04e?logo=node.js)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript)
![Tests](https://img.shields.io/badge/tests-429%20unit%2FAPI%20%2B%2030%20browser-brightgreen)

**Live demo:** https://multi-cloud-dashboard-murex.vercel.app
(sample data only; sign-in is on, and reviewer credentials come with my submission)

![Overview page](docs/screenshots/overview-light.png)

---

## Contents

- [The problem](#the-problem)
- [What it does](#what-it-does)
- [Screenshots](#screenshots)
- [Tech stack: MERN](#tech-stack-mern)
- [Architecture](#architecture)
- [REST API, validation and error handling](#rest-api-validation-and-error-handling)
- [Getting started](#getting-started)
- [Testing](#testing)
- [From Next.js to Express: the migration](#from-nextjs-to-express-the-migration)
- [Bugs I found and fixed](#bugs-i-found-and-fixed)
- [AI development experience: how I used Code0](#ai-development-experience-how-i-used-code0)
- [Known limitations](#known-limitations)

---

## The problem

Most growing companies don't run on one cloud. They have a bit of AWS, a data warehouse on Google Cloud, and something on Azure that came with an acquisition. Each provider has its own billing console, its own export format, its own currency and its own idea of what a "service" is. So the question every finance or platform lead keeps asking, *"what are we spending, on what, and is anything going wrong?"*, takes an afternoon of spreadsheets to answer.

I built Cloud Costs to answer it in one screen. You upload the billing exports each cloud already produces, and the app:

1. **Normalises** all three formats into one MongoDB schema, so costs line up across clouds.
2. **Breaks spend down** by cloud, service, team, category, account and region.
3. **Flags spikes**: any day that costs well above its normal level, with the likely cause.
4. **Tracks budgets** with a month-end forecast, and emails a **daily update**.
5. **Recommends savings**: idle VMs, oversized instances and forgotten disks, each with the command that fixes it.

---

## What it does

### Features

| Area | What you get |
| --- | --- |
| **Overview** | Spend for the period, this month so far, a month-end forecast and potential savings, plus a *Needs attention* list ranked by urgency, and daily cost by cloud and team |
| **Explore costs** | Group by any dimension (cloud, service, team tag, category, account, region) with share, daily average, week-on-week change and a trend sparkline |
| **Spikes** | Daily cost against its 7-day average for any scope, every detected spike, and the service most likely behind it |
| **Recommendations** | Idle VMs, oversized instances and unattached disks, ranked by monthly savings, each with the exact CLI command to fix it |
| **Budgets & alerts** | Monthly limits per company, cloud or team, with progress, forecast and alert history |
| **Daily update email** | Every morning: any new spike or budget alerts first, then spend and every budget's status (sent through Resend) |
| **Import data** | Drag-and-drop CSV or `.csv.gz` upload with automatic format detection, plus one-click sample data |
| **Accounts** | Admin and user roles, an *owner* account nobody else can lock out, account lockout after repeated wrong passwords, and optional sign-in for the whole dashboard |
| **Settings** | Alert recipients, spike, budget and savings thresholds, the dollar-to-rupee rate, and live connection status |
| **Works everywhere** | Light and dark themes; on phones, a top bar with a slide-in menu, a one-tap theme switch and an account menu |

### User workflows

**The morning check (finance or platform lead).** Open the email or the Overview, and look at *Needs attention*: "Azure spent 52% more than usual on 17 Dec", "Google Cloud is on track to go over budget". One click goes to the details.

**Investigating a spike (engineer).** Spikes → pick the scope (all clouds, one cloud, a team or a service) → see the day against its 7-day baseline and the service that rose the most → jump to Explore to slice it further.

**Cutting waste.** Recommendations → sort by savings → open *How to fix* → copy the command (`aws ec2 stop-instances …`, `gcloud compute snapshots create …`, `az vm resize …`).

**Onboarding data (admin).** Import → drop the AWS CUR, the GCP BigQuery export and the Azure cost export → the app detects each format, converts everything to rupees and reports rows added, updated and skipped. Re-uploading the same file updates rows instead of counting them twice.

---

## Screenshots

| Overview (dark) | Spikes |
| --- | --- |
| ![Overview in dark mode](docs/screenshots/overview-dark.png) | ![Spike detection](docs/screenshots/spikes.png) |

| Recommendations | Budgets & alerts |
| --- | --- |
| ![Savings recommendations](docs/screenshots/recommendations.png) | ![Budgets with forecasts](docs/screenshots/budgets.png) |

| Explore costs | Import data |
| --- | --- |
| ![Explore by team](docs/screenshots/explore.png) | ![Import page](docs/screenshots/import.png) |

**On a phone:** the top bar, the slide-in menu and the account menu.

![Phone layout](docs/screenshots/mobile.png)

**The daily update email:**

<img src="docs/screenshots/daily-email.png" alt="Daily update email" width="560">

---

## Tech stack: MERN

| Layer | Technology | Why |
| --- | --- | --- |
| **M: Database** | **MongoDB** (Atlas), official `mongodb` v7 driver | Aggregation pipelines (`$facet`, `$setWindowFields`, `$lookup`) do the analytics inside the database |
| **E: API** | **Express 5**, `cookie-parser`, `multer` | A REST API with middleware for security headers, rate limits, a same-origin check and the sign-in gate; multipart CSV uploads |
| **R: Frontend** | **React 19**, React Router (data loaders), Recharts, built with **Vite** | A single-page app; each route loads its data from the API before it renders, and charts load only on the pages that draw them |
| **N: Runtime** | **Node.js 26** | Runs Express locally (`npm run dev` / `npm start`) and on Vercel |
| **Language** | TypeScript (strict) | One set of types from CSV row to API response to chart |
| **Email** | Resend HTTP API | No SMTP connections to manage in serverless |
| **Hosting** | Vercel: the Express app as one Vercel Function, the React build as static files, Vercel Schedules for the daily job | Push to `main` → tested → deployed |
| **Testing** | Vitest + Supertest (unit, real-MongoDB integration, every API route), Playwright (desktop, tablet, phone) | See [Testing](#testing) |
| **CI and security** | GitHub Actions, CodeQL, gitleaks, Dependabot | Every push is linted, type-checked, tested and scanned |

---

## Architecture

```mermaid
flowchart LR
    U["Browser<br/>React 19 SPA (Vite)"] -->|"fetch /api/*<br/>JSON + session cookie"| MW
    subgraph EX["Express 5 app (server/app.ts)"]
        MW["Middleware<br/>security headers · rate limits<br/>same-origin check · sign-in gate"] --> R["REST routers<br/>views · auth · users · budgets<br/>settings · data/import · alerts"]
    end
    S["Vercel Schedules<br/>08:00 UTC daily"] -->|"Bearer CRON_SECRET"| R
    R --> Q["lib/: queries, anomalies,<br/>budgets, recommendations"]
    R --> ING["lib/ingest + parsers<br/>AWS / GCP / Azure / inventory"]
    R --> AL["lib/alerts + email"]
    Q --> DB[(MongoDB Atlas)]
    ING --> DB
    AL --> DB
    AL -->|daily update| RS[Resend email]
```

The browser only talks to the API. Locally, one Express process serves both the API and the React app (through Vite in development, from `dist/` in production). On Vercel the same Express app runs as a single function behind `/api/*`, and the React build is served from the CDN.

### How a number gets from a CSV to the screen

1. **Upload.** The React uploader sends each file to `POST /api/import` as `multipart/form-data`. Multer keeps it in memory, with a 4.5 MB cap per file; `.csv.gz` is unpacked on the server with its own size cap.
2. **Detect and parse.** The header row identifies the format (AWS CUR legacy or 2.0, GCP BigQuery export, Azure Cost Management, or resource inventory). A provider adapter maps its columns to one shared `CostRecord` shape.
3. **Normalise.** Dates become UTC days, costs are converted to rupees (the original currency and rate are kept), credits are netted out, and the team comes from tags.
4. **Roll up and de-duplicate.** Rows are summed to one record per resource per day, keyed by a hash of that grain, so re-importing a file replaces rows instead of double-counting.
5. **Aggregate.** `GET /api/overview` (and its siblings) run MongoDB pipelines: `$facet` for the overview in one round trip, `$setWindowFields` for each day's 7-day baseline, and `$lookup` to join the inventory to billing for recommendations.
6. **Render.** The page's React Router loader receives the JSON (dates travel as `{"$date": "…"}` and are revived on the client), and React draws the tiles, tables and charts.

### Project structure

```
client/               React 19 single-page app (Vite)
  main.tsx, router.tsx  Entry point and routes; each page is loaded on first visit
  Layout.tsx            The frame (sidebar, phone top bar), mounted once
  pages/                One file per page: a loader that calls the API, and the page component
  components/           Navigation, charts, forms, uploader, theme switch
  api.ts, actions.ts    fetch helpers, and every change the UI can make
server/               Express 5
  app.ts                Middleware order and the error handler
  routes/               The REST API, one router per area
  views.ts              What each page needs, redacted for non-admins
  gate.ts               "Require sign-in" (401 without a session; fails closed with 503)
  security.ts           Security headers, per-IP rate limits, same-origin check
  http.ts               Request context, form parsing, HTTP errors
  index.ts              Local server: Vite middleware in dev, static dist/ in production
api/index.ts          The Vercel Function: the same Express app
lib/                  Domain logic on Node, unit-tested
  parsers/              One adapter per cloud, plus format detection
  queries.ts            Breakdown and overview aggregations
  anomalies.ts          Spike detection
  budgets.ts            Month-to-date and forecasts
  recommendations.ts    Idle, oversized and unattached rules
  alerts.ts, email.ts   Daily update and alert emails
  auth.ts, session.ts   Accounts, scrypt hashing, signed sessions, owner rule
  request-context.ts    Per-request cookies via AsyncLocalStorage
e2e/                  Playwright browser tests
scripts/              CLI: seed, import, smoke test, reset-admin, Vercel setup
```

### Data model (MongoDB collections)

| Collection | Holds |
| --- | --- |
| `cost_records` | One document per resource per day: provider, date, service, category, team, region, cost in INR and source currency |
| `resources` | Inventory snapshot (size, vCPUs, state, CPU averages) used for recommendations |
| `budgets` | Monthly limits and their scope (company, cloud or team) |
| `alerts` | Every spike or budget alert with its delivery status; the `_id` is the de-duplication key |
| `imports` | Upload history: rows added, updated, skipped, and any warnings |
| `users` | Accounts, with scrypt password hashes, roles, the owner mark and lockout state |
| `meta` | Saved settings, the last alert run, and the once-a-day claim for the daily update |

Indexes are created once per process on startup (for example `{ date, provider }` and `{ team, date }`, plus a unique partial index that allows only one owner).

---

## REST API, validation and error handling

### Endpoints

All routes live under `/api` and return JSON. Pages read with `GET`; changes use `POST`, `PUT`, `PATCH` and `DELETE`.

| Method and path | Purpose | Who |
| --- | --- | --- |
| `GET /api/health` | Liveness check | Anyone |
| `GET /api/session` | Signed-in user and sidebar counts | Anyone |
| `GET /api/overview`, `/explore`, `/spikes`, `/recommendations`, `/budgets`, `/imports`, `/settings` | The data for each page (filters as query parameters) | Signed-in users when sign-in is required; admin-only details are redacted for others |
| `GET /api/auth/status` · `POST /api/auth/login` · `POST /api/auth/logout` · `POST /api/auth/setup` | Sign-in state, sign in (10/min per IP), sign out, create the first admin with `SETUP_CODE` | Anyone |
| `POST /api/account/password` | Change your own password | Signed in |
| `POST /api/users` · `PATCH /api/users/:email` · `PUT /api/users/:email/password` · `DELETE /api/users/:email` | Add, promote or demote, reset, remove accounts | Admin; only the owner manages admins |
| `POST /api/budgets` · `DELETE /api/budgets/:id` | Create or delete a budget | Admin |
| `PUT /api/settings` | Save settings, or reset them to the defaults | Admin |
| `POST /api/import` | Upload one billing or inventory CSV (30/min per IP) | Admin |
| `POST /api/data/sample` · `DELETE /api/data` | Load the sample data, or delete all cost data | Admin |
| `GET /api/sample/:file` | Download a generated sample CSV (allow-listed names) | Signed in when sign-in is required |
| `POST /api/alerts/run` · `POST /api/email/test` | Check for alerts now; send a test email | Admin |
| `GET /api/cron/daily` | Spike and budget checks plus the daily update | `Authorization: Bearer $CRON_SECRET`, compared in constant time |

Status codes are deliberate: `201` for created, `400` for invalid input, `401` when sign-in is needed, `403` for the wrong role or a cross-site request, `404`, `409` for conflicts (such as removing the last admin), `413` for oversized bodies, `422` for files that can't be imported, `429` with `Retry-After` for rate limits, and `503` when the database isn't reachable.

### Validation

- **Uploads:** checked for a database, an admin and a multipart body *before* the file is read; format detected from the header; rows without a date or cost skipped and counted; files in a currency with no exchange rate rejected with a clear message; gzip bombs capped.
- **Accounts:** emails normalised, passwords of at least 10 characters, eight wrong attempts lock an account for 15 minutes, and only the owner can manage admins.
- **Forms:** budgets, thresholds and recipients are validated on the server, and the client keeps what you typed when there's an error.
- **Redirects:** the `?next=` parameter is parsed the way a browser would, and only same-origin paths are allowed.

### Error handling

- One Express error handler turns known errors into their status and a readable message, and anything unexpected into a generic `500` that's logged on the server, so internals never reach the browser.
- In the React app, route error boundaries show the problem *inside* the frame, so the navigation keeps working; a `401` from any loader redirects to `/login?next=…`.
- The sign-in gate **fails closed** (503) if the database can't be reached, rather than letting people in.
- Email failures are recorded per alert and **retried on the next run**. Without email configured, alerts are still detected and listed as "not sent".
- The app works with **no database configured** and explains what to set up, instead of crashing.

### Security in the Express layer

Security headers on every response, including a strict Content-Security-Policy (`script-src 'self'`, no inline scripts); a same-origin check on every request that changes data; `httpOnly`, `sameSite=lax`, `secure` session cookies signed with HMAC-SHA256; `Cache-Control: no-store` on the API; and `x-powered-by` turned off. More in [SECURITY.md](SECURITY.md).

---

## Getting started

### Prerequisites

- Node.js **26** (`.nvmrc` included)
- MongoDB: Docker (`mongo:8`) locally, or a free MongoDB Atlas cluster

### Run it locally

```bash
git clone https://github.com/Scavenblaze/Multi-cloud-dashboard.git
cd Multi-cloud-dashboard

docker run -d --name mongo -p 27017:27017 mongo:8   # or use an Atlas URI
cp .env.example .env.local                           # set MONGODB_URI=mongodb://localhost:27017
npm install

npm run seed    # 90 days of realistic sample data across 3 clouds and 5 teams
npm run dev     # Express + Vite on http://localhost:3000
```

`npm run dev` starts the Express server with Vite in middleware mode, so the API and the React app share one port and the page hot-reloads as you edit. Open `/login` to create the first admin account (locally no setup code is needed), or just browse: sign-in is optional until you turn it on in Settings.

### Production build

```bash
npm run build   # Vite bundles the React app into dist/
npm start       # Express serves dist/ and the API (PORT, default 3000)
```

### Useful scripts

| Command | What it does |
| --- | --- |
| `npm test` | Unit, database and API tests (Vitest + Supertest) |
| `npm run test:coverage` | The same, with a coverage report |
| `npm run test:e2e` | Builds the app and runs the browser tests on desktop, tablet and phone (run `npx playwright install chromium` once first) |
| `npm run lint` / `npm run typecheck` | ESLint and `tsc --noEmit` |
| `npm run import -- file.csv` | Import exports of any size straight into the database |
| `npm run sample:generate` | Write the sample CSVs to `sample-data/` for manual upload |
| `npm run reset-admin -- you@example.com` | Recover the owner account if you're ever locked out |

### Deploy to Vercel

```bash
npm run setup:vercel
```

The script links the project, connects MongoDB Atlas from the Vercel Marketplace, generates `CRON_SECRET`, `AUTH_SECRET` and a one-time `SETUP_CODE`, and deploys. [vercel.json](vercel.json) builds the React app into `dist/`, sends `/api/*` to the Express function in [api/index.ts](api/index.ts), and falls back to `index.html` for the client-side routes. After that, every push to `main` deploys automatically once CI passes.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | yes | MongoDB connection string |
| `AUTH_SECRET` | in production | Signs session cookies (32+ random characters) |
| `CRON_SECRET` | in production | Protects the daily job |
| `SETUP_CODE` | to create the first admin | One-time code for the first account in production |
| `RESEND_API_KEY` | for email | Sends the daily update and alerts |
| `ALERT_EMAIL_TO`, `ALERT_EMAIL_FROM`, `APP_URL` | no | Default recipients, sender, and the link back in emails |
| `PORT` | no | Port for `npm run dev` / `npm start` (default 3000) |

Everything tunable (thresholds, exchange rate, recipients) can also be changed on the Settings page. The full list is in [.env.example](.env.example).

---

## Testing

| Suite | Size | What it covers |
| --- | --- | --- |
| **Vitest + Supertest** | **429 tests, 36 files, 100% of lines** (97% of branches) | Every parser, every aggregation with hand-worked rupee figures, spikes, budgets, recommendations, alerts and email, accounts and sessions; and **every Express route** over real HTTP: status codes, role checks, what non-admins see redacted, validation messages, the sign-in gate, rate limits, the same-origin check, security headers, and upload limits |
| **Playwright** | **30 tests × 3 devices** (desktop, Galaxy Tab S4, Pixel 5) | Every page renders with **no console errors** (so a Content-Security-Policy violation fails the build); the phone menu (open, close, focus, scroll lock, keyboard); the theme switch; the avatar menu; signing out; admin pages fitting a phone screen; and what a regular user can and can't see |

How I tested:

- **A real MongoDB, not mocks.** Most of the logic *is* the aggregation pipelines, so mocking the database would only prove I called it. Each test file gets its own throwaway database.
- **The API over HTTP.** Supertest drives the real Express app, with real signed session cookies for an owner, an admin and a user, so the tests check exactly what a browser would get back.
- **Signed-in browser tests.** Two test accounts sign in once through the real login page, and the sessions are reused, which keeps the suite under the login rate limit.
- **Mutation checks.** I deliberately broke the code (the spike boundary, the lockout race guard, the open-redirect check, the phone menu's scroll lock, the once-a-day email guard and dozens of others) to prove the tests fail when they should. That exposed a couple of weak tests, which I strengthened.
- **CI on every push:** lint, type-check, all unit and API tests against a MongoDB 8 service, the browser suite against a production build, a gitleaks secret scan, and CodeQL.

---

## From Next.js to Express: the migration

The first version of this app was built on Next.js, which played the role Express usually plays in MERN. To match the brief's stack exactly, I moved it to a classic MERN setup: an **Express 5** API on **Node.js** and a **React** single-page app, with the same MongoDB layer. The git history shows this as its own set of commits on top of the Next.js version, rather than a rewrite from scratch.

**What stayed the same:** everything in `lib/` (parsers, aggregations, alerts, auth), the UI components, the styling, the browser tests and the deployment target. The e2e suite was used unchanged as the acceptance test: the Express version had to pass the same 30 tests on all three devices.

**What changed:**

| Next.js version | Express version |
| --- | --- |
| Server Components fetched data while rendering | Each page has a React Router loader that calls a `GET /api/…` endpoint |
| Server Actions handled forms | REST routes (`POST`, `PUT`, `PATCH`, `DELETE`) with the same validation and messages |
| `proxy.ts` gated sign-in and rate-limited | Express middleware: `server/gate.ts` and `server/security.ts` |
| `cookies()` from `next/headers` | A per-request cookie store in `AsyncLocalStorage`, so `lib/` didn't need rewriting |
| Inline theme script, so the CSP couldn't be strict | `public/theme.js`, and the CSP is now `script-src 'self'` |

**Problems the migration surfaced, and how they were caught:**

- **The phone menu closed itself on first load.** React Router renders a fallback frame while the first data loads, then swaps in the real one, which reset a menu opened in that moment. Seven phone and tablet browser tests failed. The fix was a layout route with no loader, so the frame mounts once and stays.
- **The Vercel build would not have started.** A local `vercel build` showed the function compiled as ES modules with extensionless imports, which Node can't load. `api/tsconfig.json` now builds it as CommonJS, and a unit test fails if that ever regresses.
- **Request context lost inside body parsers.** Express body parsers resume the middleware chain from stream callbacks, which drops `AsyncLocalStorage`. The context is now entered per route handler, after parsing.
- **Dates arriving as strings.** JSON has no date type, so dates are tagged as `{"$date": …}` by the API and revived on the client.
- **New CodeQL findings.** CodeQL understands Express request data as user input, so it looked at code it had treated as trusted under Next.js. It found a real one: the email check could backtrack for about 2 seconds on one crafted 100 KB request, and it runs on the public sign-in form. The pattern now can't backtrack, with a test that fails on the old one. Settings keys are now taken from the allowlist itself, and a log line strips line breaks.

---

## Bugs I found and fixed

Some of the more interesting ones, and what they taught me:

| Bug | Cause | Fix |
| --- | --- | --- |
| **Open redirect on login.** `?next=/\evil.com` sent users off-site | A hand-rolled check missed that browsers treat `\` as `/` | Parse `next` with the URL parser, as a browser would, and allow same-origin paths only ([lib/nav.ts](lib/nav.ts)) |
| **A second admin could lock the owner out** | Any admin could demote any other admin | Added an *owner* account; only the owner manages admins, nobody can change the owner from the app, and it's enforced on the server |
| **The daily email silently stopped** | Alerts were de-duplicated, and the demo data never changes, so after day one there was "nothing new" | A daily update that always goes out, with an atomic once-per-day claim in MongoDB so a retried schedule can't send two |
| **The phone menu ignored or dropped taps right after load** | In both versions, the menu lived in part of the page that was re-created once data arrived | Keep the frame (top bar and menu) mounted from first paint, with browser tests that open the menu immediately |
| **The budget form scrolled sideways on phones** | `grid-template-columns: 1fr 1fr` can't shrink below its content | `minmax(0, 1fr)`, then a single column under 560 px, with a browser test for both |
| **Right-sizing suggested half a vCPU** | Halving an odd core count | Round down, with tests for odd sizes |

---

## AI development experience: how I used Code0

I used **Code0** as a pair-programmer for the parts of the project where a second pair of eyes and a fast, careful executor paid off: upgrades, security review, test infrastructure and CI. I kept the product decisions, the architecture and the final say on every change.

### How I worked with it

Code0 follows a **plan → approve → build → verify** loop. For anything non-trivial it wrote a plan first, asked me the questions that were genuinely mine to answer, and only then wrote code. That suited me. I could review the approach before reviewing a diff, and it stopped and asked instead of guessing when something needed a decision.

### Five tasks where I used Code0

1. **Upgrading the runtime before it broke the deploy.** Vercel deprecated Node 20, and deploys targeting it were about to fail. Code0 flagged this, moved the project to **Node 26** (`engines`, `.nvmrc`, `@types/node`) and raised the TypeScript target to ES2022. It asked whether to also jump to TypeScript 7; I chose to defer that to keep the change small and safe.

2. **A security review that found a real bug.** I asked for a vulnerability sweep. Code0 ran a dedicated security review, which found the **open redirect** in the login flow (the backslash bypass in the table above). It fixed it with a shared `safeNext` helper, which the Express sign-in route still uses today. It also added HSTS and tighter Content-Security-Policy directives, per-IP rate limiting on login and upload, a `SECURITY.md`, and a `security.txt`.

3. **Building the test foundation.** Code0 set up **Vitest** with the first suites for the riskiest pure logic (the three cloud parsers, format detection, date and money helpers), added a MongoDB integration test for the Overview aggregator, and set up **Playwright** with desktop, tablet and phone profiles that seed sample data before the run. I later grew this into the 429 unit and API tests and 30 browser tests above.

4. **CI/CD and supply-chain safety.** It wrote the GitHub Actions pipeline (lint → type-check → tests against a `mongo:8` service → browser tests) and added **gitleaks** secret scanning, **CodeQL** code scanning and **Dependabot** for npm and Actions updates, each with least-privilege permissions.

5. **Migrating the daily job and fixing a maths bug.** It moved the daily alert job from legacy Vercel Cron Jobs to **Vercel Schedules**, and fixed the right-sizing rule that halved odd vCPU counts into fractions.

### Where I pushed back, or it did

- I asked for "post-quantum encryption of credentials". Code0 explained honestly why that didn't fit: there are no stored secrets to encrypt (they live in Vercel), passwords are one-way scrypt hashes, and sessions use HMAC-SHA256, which is already quantum-resistant. It suggested **secret hygiene** instead (scanning, rotation, least-privilege database users), which is what we did.
- In the Next.js version, it found in the framework's docs that a strict nonce-based CSP would **disable partial prerendering** for the whole app. It laid out the trade-off, and I decided to keep the policy as it was plus the safe directives. Moving to Express and a static React build later removed that trade-off, and the CSP is now strict.

### How I verified its work

- Code0's environment had no MongoDB or browser, so it couldn't run the database or browser tests itself, and it said so plainly instead of claiming a pass. **Those suites were run against a real MongoDB locally and in CI**, where they pass on every push.
- Its work went through the same gate as everything else: lint, type-check, tests, the secret scan and CodeQL.
- Commits it authored carry a `Co-authored-by: Code-Zero` trailer, so its contributions are traceable in the history.

**My takeaway:** Code0 was most valuable as a careful reviewer and fast executor on well-defined, high-stakes work like security, upgrades and CI. It was least useful when I hadn't decided what I wanted yet. The quality of the output tracked the quality of my questions.

---

## Known limitations

- **CSV upload only:** there's no automatic pulling from the clouds' billing APIs yet. Uploads are capped at about 4.4 MB per file (about 100 MB of CSV when gzipped) by Vercel's request limit; `npm run import` handles anything bigger.
- **One fixed exchange rate** per currency, not historical daily rates.
- **Simple statistics:** spikes use a 7-day average and forecasts a 7-day run rate, with no seasonality or weekday awareness.
- **No per-team permissions:** every signed-in user sees every team's data. There's no 2FA, SSO or password-reset email yet.
- **Rate limits are per server instance** (in-memory); a Vercel firewall rule or a shared store would make them global.
- **Recommendations need an inventory CSV,** because billing exports don't include CPU usage, and savings are estimates (for example 50% for one size down).
- **On the free Vercel plan** the daily job can start up to 15 minutes late. Resend's shared sender only delivers to the account owner until a domain is verified.

### What I'd build next

Automatic daily pulls from each cloud's billing API, historical exchange rates, weekday-aware anomaly detection, per-team access control, and direct-to-storage uploads for very large exports.

---

Built by [Scavenblaze](https://github.com/Scavenblaze)
