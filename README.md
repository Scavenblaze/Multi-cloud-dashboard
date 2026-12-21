# Multi-cloud cost dashboard

AWS, Google Cloud and Azure spend in one place. It imports each provider's billing export (CSV), normalizes them into one MongoDB schema, and uses aggregation pipelines to show cost by **provider, service, team tag and day**. It flags **cost spikes** (any day more than 40% above its trailing 7-day average), sends **budget and spike alerts by email** in a **daily update**, and **recommends cuts** (idle VMs, unattached disks, oversized instances). On phones and tablets it switches to a top bar with a slide-in menu, a one-tap light/dark switch and an account menu.

Built on the MERN stack: **MongoDB**, **Express 5** on **Node.js**, and **React 19** (a Vite single-page app with React Router), with Recharts for the charts. On Vercel the Express app runs as one Vercel Function, the React build is served as static files, and a daily Vercel Schedules job sends the alerts.

**Live demo:** https://multi-cloud-dashboard-murex.vercel.app (sample data)

| Page | What it shows |
| --- | --- |
| **Overview** | What needs attention (spikes, budgets at risk, savings, untagged spend), spend and forecast, daily cost by cloud, cost by team and top services |
| **Explore costs** | Any dimension (cloud, service, team, category, account, region) with share, daily average, week-over-week change and trend |
| **Spikes** | Daily cost vs its 7-day average for any scope, plus every detected spike with its likely cause |
| **Recommendations** | Idle / oversized VMs and unattached disks, ranked by monthly savings, each with the CLI command that fixes it |
| **Budgets & alerts** | Budgets per cloud, team or company with forecasts, and the alert history |
| **Import data** | CSV upload with format detection, where to find each cloud's export, sample data, import history |
| **Settings** | Sign-in requirement and accounts (admins and users); alert recipients, sender name and a pause switch; spike, budget and savings thresholds; the dollar-to-rupee rate (optionally re-applied to existing data); the default period; a test email; and connection status |

## Deploy to Vercel

You need a Vercel account and a MongoDB database. The MongoDB Atlas free tier works, and the setup script can install it from the Vercel Marketplace for you.

```bash
npm install
npm run setup:vercel
```

The script logs in, links the project, connects MongoDB (Atlas integration, or `MONGODB_URI` from your shell), generates `CRON_SECRET`, generates `AUTH_SECRET` and a one-time `SETUP_CODE`, copies any optional settings you have exported (`RESEND_API_KEY`, `ALERT_EMAIL_FROM`, `ALERT_EMAIL_TO`), and deploys to production. Then open `/login`, create the admin account with the setup code it prints, and click **Load sample data** on the Import page.

To set it up by hand instead: import the repo in Vercel, add the environment variables below, and deploy. If you bring your own Atlas cluster, allow connections from Vercel (Atlas → Network Access → `0.0.0.0/0`, or Vercel's static IPs on paid plans).

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | yes | MongoDB connection string |
| `MONGODB_DB` | no | Database name (default `cloud_costs`) |
| `CRON_SECRET` | yes in production | Protects `/api/cron/daily`; Vercel sends it with each scheduled run |
| `RESEND_API_KEY` | for email | Alerts are sent through [Resend](https://resend.com). The Resend integration in the Vercel Marketplace sets it |
| `ALERT_EMAIL_TO` | no | Starting value for the alert recipients, which you can change in Settings |
| `ALERT_EMAIL_FROM` | no | Defaults to Resend's shared `onboarding@resend.dev`, which only delivers to your own Resend account address. Use an address on a domain verified in Resend to email anyone |
| `APP_URL` | no | Link back to the dashboard in alert emails |
| `AUTH_SECRET` | yes in production | Signs sign-in session cookies. Any random string of 32+ characters |
| `SETUP_CODE` | to create the first admin | Asked for when creating the first admin account at `/login`. Does nothing once an admin exists |
| `SPIKE_THRESHOLD` / `SPIKE_MIN_DELTA` | no | Starting values: `0.4` (40%) and a `₹2000` minimum increase |
| `IDLE_AVG_CPU`, `IDLE_MAX_CPU`, `OVERSIZED_AVG_CPU`, `OVERSIZED_MAX_CPU` | no | Starting CPU limits for savings rules: `5`, `15`, `20`, `50` |
| `USD_INR_RATE` | no | Starting rupees-per-dollar rate for USD exports (`88`). Any other currency needs `<CODE>_INR_RATE`, e.g. `EUR_INR_RATE` |
| `ALERT_LOOKBACK_DAYS` | no | Only alert on spikes in the latest N days of data (default 3) |
| `TEAM_TAG_KEYS` | no | Tag/label keys read as the team (default `team,owner-team,owner_team,cost-center,costcenter`) |

### Accounts

There are two roles. **Admins** can change settings, import or delete data, manage budgets, run alert checks and add, reset or remove users. **Users** can view every page and change their own password. Every action that changes data checks for an admin on the server, not just in the UI.

The first admin is created at `/login` with `SETUP_CODE` and becomes the **owner**. Only the owner can add, promote, demote, reset or remove admins, and nobody can demote, reset or remove the owner from the app, so a second admin (or someone who steals one) can't lock the owner or other admins out. The owner changes their own password under **Settings → Your account**. Admins add people under **Settings → Accounts**. Passwords are hashed with scrypt; sessions are HMAC-signed cookies that last 7 days, and changing a password signs that account out everywhere. Eight wrong passwords in a row lock an account for 15 minutes.

**Locked out of the admin account?** After wrong passwords, just wait 15 minutes. If someone changed your password, demoted you or deleted your account, run this from the project folder with the live database's connection string (MongoDB Atlas → your cluster → Connect → Drivers):

```bash
MONGODB_URI='mongodb+srv://…' npm run reset-admin -- you@example.com
```

It sets a new random password (printed once), unlocks the account, makes it an admin and the owner and signs it out everywhere, or re-creates it if it was deleted. Add `MONGODB_DB=…` if you changed the database name. Then sign in, change the password and remove any account you don't recognise. To sign everyone out at once instead, replace `AUTH_SECRET` in Vercel and redeploy.

**Settings → Access → Require sign-in** decides whether signed-out visitors can view the dashboard. When it's off, anyone with the link can look but not change anything. When it's on, the Express API answers 401 to everyone without a session (see [server/gate.ts](server/gate.ts)) and the React app sends them to `/login`. The cron route always uses `CRON_SECRET` instead.

Anything changed on the Settings page is saved in MongoDB (`meta` collection, `_id: "settings"`) and overrides the variables above. **Reset to defaults** goes back to them.

Without email settings, everything still works: alerts are detected, logged on the Budgets page and marked "not sent". They are sent on the next check once email is set up, if they are still current. **Settings → Send test email** confirms delivery.

## Local development

```bash
docker run -d --name mongo -p 27017:27017 mongo:8   # or use an Atlas URI
cp .env.example .env.local                           # set MONGODB_URI=mongodb://localhost:27017
npm install
npm run seed      # load 90 days of sample data (or use the button in the app)
npm run dev       # http://localhost:3000
```

`npm run dev` starts the Express server with Vite in middleware mode, so the API and the React app share one port and the page hot-reloads as you edit. `npm run build` bundles the client into `dist/`, and `npm start` runs Express in production mode, serving that build and the API (set `PORT` to change the port).

Other scripts: `npm run sample:generate` writes the sample CSVs to `sample-data/` for manual upload. `npm run import -- file.csv file.csv.gz ...` imports exports of any size directly, gzipped or not. `npm run smoke` prints the main aggregations, spikes, recommendations and budgets. `npm test` runs the Vitest suite (the data layer in `lib/`, plus every Express route through [supertest](https://github.com/forwardemail/supertest)), and `npm run test:coverage` adds a coverage report. The database tests use a throwaway database on the MongoDB at `MONGODB_TEST_URI` (default `mongodb://127.0.0.1:27017`, which the Docker command above provides). `npm run test:e2e` builds the app and runs the Playwright browser tests on desktop, tablet and mobile viewports (run `npx playwright install chromium` once first). CI runs both suites against a MongoDB service on every push and pull request, and scans for committed secrets. See [SECURITY.md](SECURITY.md) for reporting vulnerabilities and handling secrets.

## How it works

### Architecture

```
client/   React 19 + React Router (Vite). Each page has a loader that fetches its data from the API before it renders.
server/   Express 5: app.ts (middleware), routes/ (the REST API), views.ts (the data each page needs, redacted for
          non-admins), gate.ts (the sign-in requirement), security.ts (headers, rate limits, same-origin check)
lib/      Shared logic on Node: MongoDB access and aggregations, CSV parsers, auth, alerts and email
api/      The Vercel Function entry: the same Express app
```

The browser only ever talks to the Express API: `GET /api/overview`, `/api/explore`, `/api/spikes` and so on return what each page needs, and changes go through `POST`, `PUT`, `PATCH` and `DELETE` routes such as `/api/budgets`, `/api/settings`, `/api/users` and `/api/import` (multipart uploads via multer). Sessions are signed `httpOnly` cookies; every route that changes data checks the role on the server.

### One schema for three clouds

Each export is parsed by a provider-specific adapter ([lib/parsers](lib/parsers)), then rolled up to one document per resource per day in `cost_records`:

```ts
{ _id, provider: "aws" | "gcp" | "azure", date /* UTC day */, accountId, accountName,
  service /* "EC2", "BigQuery", "Managed Disks" */, serviceRaw, category /* compute, storage, … */,
  sku, resourceId /* lowercased */, region, team /* from tags, or "untagged" */, env, tags,
  usageAmount, usageUnit, listCost, cost /* net of credits, in INR */, currency, sourceCurrency, fxRate, importId, importedAt }
```

| Provider | Export | Notes |
| --- | --- | --- |
| AWS | Cost and Usage Report, legacy (`lineItem/…`) or CUR 2.0 (`line_item_…`) | EBS, NAT Gateway and data transfer are split out of `AmazonEC2`; tags come from `resourceTags/user:*` or `resource_tags` |
| Google Cloud | BigQuery billing export saved as CSV (dotted or underscored names) | `credits` (JSON array or number) are netted into `cost`; labels as JSON `[{key,value}]`; Persistent Disk and egress are split out of Compute Engine |
| Azure | Cost Management export (EA/MCA actual or amortized) | US dates, brace-less `"k": "v"` tag blobs, Managed Disks split out of Storage |
| Inventory | `provider, resource_id, resource_type, size, vcpus, memory_gb, state, attached_to, avg_cpu_pct_14d, max_cpu_pct_14d, avg_mem_pct_14d, region, team` | Billing exports carry no CPU or attachment data, so recommendations need this snapshot (e.g. from CloudWatch, Cloud Monitoring or Azure Monitor). `state` can use each cloud's own words: AWS `available`/`in-use`, Azure `Unattached`/`VM running`/`deallocated`, GCP `RUNNING`. A disk with no recognised state counts as unattached when `attached_to` is empty |

The format is detected from the header row. Each record's `_id` is a hash of its daily grain, so re-importing a file (such as AWS's re-delivered month-to-date CUR) replaces rows instead of double-counting them.

### Aggregations

- **Breakdowns** ([lib/queries.ts](lib/queries.ts)): one `$facet` pipeline returns the total, previous period, provider, day × provider, service, team × provider and category groupings in a single round trip.
- **Spikes** ([lib/anomalies.ts](lib/anomalies.ts)): `$group` by scope and day, then `$setWindowFields` with `window: { range: [-7, -1], unit: "day" }` averages the 7 calendar days *before* each day, so a spike doesn't inflate its own baseline. By default a day is flagged when `cost > 1.4 × avg7` and at least ₹2,000 above it, with at least 5 days of history. Both thresholds can be changed in Settings. This runs for the total, each provider, each team and each service in one `$facet`. Likely drivers are the services with the biggest increase over their own baseline that day.
- **Recommendations** ([lib/recommendations.ts](lib/recommendations.ts)): the inventory is joined to the last 30 days of billing with `$lookup`, the run rate is computed, and each resource is classified with `$switch`:
  - **Idle VM**: running, average CPU < 5% and peak < 15% over 14 days, so stop it (saves 100%)
  - **Oversized**: average CPU < 20%, peak < 50%, at least 4 vCPUs (all limits are defaults you can change in Settings), so drop one size, e.g. `m5.4xlarge → m5.2xlarge` (saves about 50%)
  - **Unattached disk**: snapshot, then delete (saves 100%, less the snapshot cost)
- **Budgets** ([lib/budgets.ts](lib/budgets.ts)): month-to-date plus a forecast of `MTD + trailing 7-day average × days left`. Alerts fire at 80% and 100% of the limit, and once a month when the forecast exceeds it.

Date ranges are anchored to the **latest day in the data**, not today, because billing exports lag by a day or more.

### Alerts

`/api/cron/daily` runs at 08:00 UTC through Vercel Schedules (see [vercel.json](vercel.json); on the Hobby plan a run can start up to 15 minutes late). It detects spikes in the latest 3 days of data and budget crossings, and skips anything already notified (the dedupe key is the `_id` in the `alerts` collection). The Settings recipients get one **daily update** every day, even when nothing is new: their new alerts first, then month-to-date spend and every budget's status. A claim in the `meta` collection keeps it to one per day (UTC) if the schedule fires twice. Budgets with their own recipients email those recipients only when they have new alerts. Failed sends are retried on the next run. **Check for alerts now** on the Budgets or Settings page runs the same checks but emails only new alerts, never the daily update.

### Limits

- Vercel caps request bodies at 4.5 MB, so the uploader sends one file per request and rejects larger files. Gzipped exports (`.csv.gz`, which is how AWS delivers CURs) are unpacked on the server, so a 4.4 MB upload can hold about 100 MB of CSV. For anything bigger, split by day or month, or use `npm run import` locally against the same database.
- Costs are converted to Indian rupees on import, at `USD_INR_RATE` for USD exports. The original currency and rate are kept on each record. A file in a currency with no rate set is rejected.

## Sample data

[lib/sample.ts](lib/sample.ts) generates 90 days (ending yesterday) of about ₹24 lakh a month of spend (US$27k at the default rate) across 5 teams, in each provider's real column format, so it runs through the same parsers as a real upload. It contains planted findings: a runaway BigQuery query (company-wide spike), an AWS egress spike, a Lambda retry storm, Azure Log Analytics debug logging left on (recent, so it triggers an email), 3 idle VMs, 3 oversized instances and 4 unattached disks.
