// The data behind each page, as the React client receives it from GET /api/<page>. Each builder does the queries
// the page needs and returns only what it shows: documents are mapped to plain view objects instead of being sent
// whole, so nothing reaches the browser by accident. Alert email addresses, for example, are only included for
// admins, as the pages have always shown them.
import { DIMENSIONS, getBounds, getBreakdown, getMonthToDate, getOverview, getRecentImports, parseFilters, type Dimension } from "../lib/queries";
import { getSettings, getSavedSettings, defaultSettings, type AppSettings } from "../lib/settings";
import { getAttention } from "../lib/attention";
import { detectSpikes, getScopeKeys, getScopeSeries, getSpikeDrivers } from "../lib/anomalies";
import { getRecommendations } from "../lib/recommendations";
import { evaluateBudgets, type BudgetEvaluation } from "../lib/budgets";
import { getAlertHistory, getLastAlertRun, getLastDailyUpdate } from "../lib/alerts";
import { emailConfigured, senderAddress, SHARED_SENDER } from "../lib/email";
import { collections, isDbConfigured } from "../lib/mongodb";
import { countUsers, getCurrentUser, getOwnerEmail, listUsers, type CurrentUser } from "../lib/auth";
import { authSecret } from "../lib/session";
import { addDays, ymd } from "../lib/dates";
import { longDate } from "../lib/format";
import { REC_LABEL, type SpikeScope } from "../lib/labels";

export type Query = Record<string, string | string[] | undefined>;

/** What a data page shows instead of its content: no database yet, or a database with no billing data. */
export type Guard = { guard: "setup" } | { guard: "empty"; canLoad: boolean };

async function dataGuard(): Promise<Guard | null> {
  if (!isDbConfigured()) return { guard: "setup" };
  if (!(await getBounds())) return emptyGuard();
  return null;
}

// Also used when the data disappears between the guard and the queries (someone cleared it mid-request).
const emptyGuard = async (): Promise<Guard> => ({ guard: "empty", canLoad: (await getCurrentUser())?.role === "admin" });

const people = (list: string[], showAddresses: boolean) =>
  showAddresses ? list.join(", ") : `${list.length} ${list.length === 1 ? "person" : "people"}`;

// ---------------------------------------------------------------------------------------------------- app shell

export interface NavCounts {
  spikes: number;
  budgets: number;
  recs: number;
  dataThrough: string;
  emailOn: boolean;
}

/** The sidebar and top bar: who's signed in, whether sign-in is possible, and the badge counts. Never fails: the
 *  shell still renders, without counts or account controls, if the database can't be reached. */
export async function sessionView() {
  let counts: NavCounts | null = null;
  let user: CurrentUser | null = null;
  let canSignIn = false;
  if (isDbConfigured()) {
    try {
      const [me, settings] = await Promise.all([getCurrentUser(), getSettings()]);
      user = me;
      canSignIn = true;
      const a = me || !settings.requireLogin ? await getAttention() : null;
      if (a) {
        counts = {
          spikes: a.spikes.length,
          budgets: a.budgets.length,
          recs: a.recs.length,
          dataThrough: longDate(a.dataThrough),
          emailOn: a.emailOn,
        };
      }
    } catch (err) {
      console.error("[session] nav data failed", err);
    }
  }
  return { user, canSignIn, counts };
}

/** The sign-in page: which form to show, or why sign-in can't work yet. */
export async function authStatusView() {
  const db = isDbConfigured();
  const authReady = Boolean(authSecret());
  if (!db || !authReady) return { db, authReady, user: null, needsSetup: false, needsCode: false };
  const [user, users] = await Promise.all([getCurrentUser(), countUsers()]);
  return {
    db,
    authReady,
    user,
    needsSetup: users === 0,
    needsCode: process.env.NODE_ENV === "production" || Boolean(process.env.SETUP_CODE),
  };
}

// ------------------------------------------------------------------------------------------------------ overview

export async function overviewView(query: Query) {
  const guard = await dataGuard();
  if (guard) return guard;
  const { defaultDays } = await getSettings();
  const filters = parseFilters(query, defaultDays);
  const [overview, mtd, att] = await Promise.all([getOverview(filters), getMonthToDate(filters.provider), getAttention()]);
  if (!overview || !mtd || !att) return emptyGuard();
  return {
    guard: null,
    filters,
    defaultDays,
    overview,
    mtd,
    attention: {
      spikes: att.spikes.slice(0, 4).map((s) => ({ scope: s.scope, key: s.key, day: s.day, cost: s.cost, avg7: s.avg7, pctAbove: s.pctAbove })),
      budgets: att.budgets.map((b) => ({ name: b.budget.name, status: b.status, mtd: b.mtd, monthlyLimit: b.budget.monthlyLimit, forecast: b.forecast })),
      recCount: att.recs.length,
      topRec: att.recs[0] ? { name: att.recs[0].name, label: REC_LABEL[att.recs[0].type], monthlySavings: att.recs[0].monthlySavings } : null,
      savings: att.savings,
      untagged: att.untagged,
      untaggedShare: att.untaggedShare,
      emailOn: att.emailOn,
    },
  };
}

// ------------------------------------------------------------------------------------------------------- explore

export async function exploreView(query: Query) {
  const guard = await dataGuard();
  if (guard) return guard;
  const { defaultDays } = await getSettings();
  const filters = parseFilters(query, defaultDays);
  const dim: Dimension = typeof query.by === "string" && Object.hasOwn(DIMENSIONS, query.by) ? (query.by as Dimension) : "service";
  const breakdown = await getBreakdown(dim, filters);
  if (!breakdown) return emptyGuard();
  return {
    guard: null,
    filters,
    defaultDays,
    dim,
    dimensions: (Object.keys(DIMENSIONS) as Dimension[]).map((key) => ({ key, label: DIMENSIONS[key].label })),
    breakdown,
  };
}

// -------------------------------------------------------------------------------------------------------- spikes

const SCOPES: SpikeScope[] = ["total", "provider", "team", "service"];

export async function spikesView(query: Query) {
  const guard = await dataGuard();
  if (guard) return guard;
  const filters = parseFilters({ ...query, days: query.days ?? "90" });
  const scope: SpikeScope = SCOPES.includes(query.scope as SpikeScope) ? (query.scope as SpikeScope) : "total";
  const keys = await getScopeKeys(scope);
  const key = typeof query.key === "string" && keys.includes(query.key) ? query.key : keys[0];
  const bounds = await getBounds();
  if (!bounds) return emptyGuard();
  const from = addDays(bounds.max, -(filters.days - 1));
  const [series, spikes, { spikeThreshold, spikeMinDelta }] = await Promise.all([
    getScopeSeries(scope, key, filters.days),
    detectSpikes({ from, to: bounds.max }),
    getSettings(),
  ]);
  const drivers = await getSpikeDrivers([...new Set(spikes.map((s) => s.day.getTime()))].map((t) => new Date(t)));
  return {
    guard: null,
    days: filters.days,
    scope,
    key,
    keys,
    series,
    spikeThreshold,
    spikeMinDelta,
    // The likely cause is the service that rose most above its own normal that day (not shown for service spikes).
    spikes: spikes.map((s) => {
      const top = s.scope === "service" ? undefined : (drivers.get(ymd(s.day)) ?? []).find((d) => d.delta >= 1);
      return { ...s, cause: top ? { key: top.key, delta: top.delta } : null };
    }),
  };
}

// ----------------------------------------------------------------------------------------------- recommendations

export async function recommendationsView() {
  const guard = await dataGuard();
  if (guard) return guard;
  const [{ items, inventoryCount }, s] = await Promise.all([getRecommendations(), getSettings()]);
  return {
    guard: null,
    items,
    inventoryCount,
    rules: { idleAvgCpu: s.idleAvgCpu, idleMaxCpu: s.idleMaxCpu, oversizedAvgCpu: s.oversizedAvgCpu, oversizedMaxCpu: s.oversizedMaxCpu },
  };
}

// ------------------------------------------------------------------------------------------------------- budgets

function budgetCard(e: BudgetEvaluation, recipients: string[], isAdmin: boolean) {
  const to = e.budget.emails.length ? e.budget.emails : recipients;
  return {
    id: e.budget._id,
    name: e.budget.name,
    monthlyLimit: e.budget.monthlyLimit,
    scopeLabel: e.scopeLabel,
    status: e.status,
    mtd: e.mtd,
    forecast: e.forecast,
    pctUsed: e.pctUsed,
    pctForecast: e.pctForecast,
    crossed: e.crossed,
    alertsTo: to.length ? `Alerts to ${people(to, isAdmin)}` : "No alert recipients",
  };
}

export async function budgetsView() {
  const guard = await dataGuard();
  if (guard) return guard;
  const [{ evaluations, anchor }, history, teams, settings, me] = await Promise.all([
    evaluateBudgets(),
    getAlertHistory(),
    collections().then((c) => c.costs.distinct("team")),
    getSettings(),
    getCurrentUser(),
  ]);
  const isAdmin = me?.role === "admin";
  return {
    guard: null,
    isAdmin,
    anchor,
    emailConfigured: emailConfigured(),
    alertsEnabled: settings.alertsEnabled,
    budgetWarnAt: settings.budgetWarnAt,
    teams: isAdmin ? teams.filter((t) => t !== "untagged").sort() : [],
    budgets: evaluations.map((e) => budgetCard(e, settings.recipients, isAdmin)),
    history: history.map((a) => ({
      id: a._id,
      kind: a.kind,
      subject: a.subject,
      detail: a.detail,
      status: a.status,
      createdAt: a.createdAt,
      note: a.status === "sent" ? people(a.recipients, isAdmin) : isAdmin ? a.error : null,
    })),
  };
}

// -------------------------------------------------------------------------------------------------------- import

export async function importsView() {
  if (!isDbConfigured()) return { guard: "setup" as const };
  const [imports, me] = await Promise.all([getRecentImports(12), getCurrentUser()]);
  return {
    guard: null,
    signedIn: Boolean(me),
    isAdmin: me?.role === "admin",
    imports: imports.map((i) => ({
      id: i._id,
      filename: i.filename,
      kind: i.kind,
      rows: i.rows,
      inserted: i.inserted,
      updated: i.updated,
      minDate: i.minDate,
      maxDate: i.maxDate,
      createdAt: i.createdAt,
    })),
  };
}

// ------------------------------------------------------------------------------------------------------ settings

export async function settingsView() {
  if (!isDbConfigured()) return { guard: "setup" as const };
  const [bounds, records, lastRun, lastDaily, s, saved, me] = await Promise.all([
    getBounds(),
    collections().then((c) => c.costs.estimatedDocumentCount()),
    getLastAlertRun(),
    getLastDailyUpdate(),
    getSettings(),
    getSavedSettings(),
    getCurrentUser(),
  ]);
  const isAdmin = me?.role === "admin";
  const [users, owner] = isAdmin ? await Promise.all([listUsers(), getOwnerEmail()]) : [[], null];
  // Only admins see the alert recipients; everyone else gets the count.
  const settings: AppSettings = isAdmin ? s : { ...s, recipients: [] };
  return {
    guard: null,
    me,
    isAdmin,
    viewerIsOwner: isAdmin && owner === me?.email,
    settings,
    recipientCount: s.recipients.length,
    customized: Object.keys(saved) as (keyof AppSettings)[],
    defaults: defaultSettings(),
    accounts: users.map((u) => ({
      email: u._id,
      name: u.name,
      role: u.role,
      lastLogin: u.lastLoginAt ? `last signed in ${longDate(u.lastLoginAt)}` : "never signed in",
      isYou: u._id === me?.email,
      isOwner: u._id === owner,
    })),
    email: { configured: emailConfigured(), sender: senderAddress(), sharedSender: senderAddress() === SHARED_SENDER },
    connections: {
      records,
      bounds,
      lastRun: lastRun ? { at: lastRun.at, newAlerts: lastRun.result.newAlerts } : null,
      lastDaily,
      cronSecret: Boolean(process.env.CRON_SECRET),
      authSecret: Boolean(authSecret()),
    },
  };
}

export type SessionView = Awaited<ReturnType<typeof sessionView>>;
export type AuthStatusView = Awaited<ReturnType<typeof authStatusView>>;
export type OverviewView = Awaited<ReturnType<typeof overviewView>>;
export type ExploreView = Awaited<ReturnType<typeof exploreView>>;
export type SpikesView = Awaited<ReturnType<typeof spikesView>>;
export type RecommendationsView = Awaited<ReturnType<typeof recommendationsView>>;
export type BudgetsView = Awaited<ReturnType<typeof budgetsView>>;
export type ImportsView = Awaited<ReturnType<typeof importsView>>;
export type SettingsView = Awaited<ReturnType<typeof settingsView>>;
