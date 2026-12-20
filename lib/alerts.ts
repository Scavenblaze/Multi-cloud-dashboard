import { collections } from "./mongodb";
import { addDays, ymd } from "./dates";
import { detectSpikes, type Spike } from "./anomalies";
import { evaluateBudgets, type BudgetEvaluation } from "./budgets";
import { renderEmail, sendEmail } from "./email";
import { getSettings } from "./settings";
import { longDate, pct, money } from "./format";
import { getBounds, getMonthToDate } from "./queries";
import { PROVIDER_LABEL, prettyKey, type AlertDoc, type MetaDoc, type Provider } from "./types";

const LOOKBACK_DAYS = Number(process.env.ALERT_LOOKBACK_DAYS ?? 3);

export function spikeName(s: Pick<Spike, "scope" | "key">) {
  if (s.scope === "total") return "Total cloud spend";
  if (s.scope === "provider") return PROVIDER_LABEL[s.key as Provider] ?? s.key;
  if (s.scope === "team") return `Team ${s.key}`;
  return prettyKey(s.key);
}


interface PendingAlert {
  _id: string;
  kind: AlertDoc["kind"];
  subject: string;
  detail: string;
  recipients: string[];
}

export interface AlertRunResult {
  checkedThrough: string | null;
  spikesFound: number;
  newAlerts: number;
  emails: { to: string[]; status: string; error: string | null; alerts: number; daily?: true }[];
}

const DAILY_UPDATE = "dailyUpdate";

// Claims today's daily update (UTC) so a repeated delivery of the schedule can't email it twice. Returns the
// claim's previous state, to put back if the email doesn't go out, or false when today's update is already taken.
async function claimDailyUpdate(day: string) {
  const { meta } = await collections();
  try {
    const before = await meta.findOneAndUpdate(
      { _id: DAILY_UPDATE, value: { $ne: day } },
      { $set: { value: day, at: new Date() } },
      { upsert: true, returnDocument: "before" },
    );
    return { before };
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}

async function releaseDailyUpdate(day: string, before: MetaDoc | null) {
  const { meta } = await collections();
  if (before) await meta.replaceOne({ _id: DAILY_UPDATE, value: day }, before);
  else await meta.deleteOne({ _id: DAILY_UPDATE, value: day });
}

export async function getLastDailyUpdate() {
  const { meta } = await collections();
  const doc = await meta.findOne({ _id: DAILY_UPDATE });
  return doc ? doc.at : null;
}

const TONE = { over: "bad", "at-risk": "warn", ok: "ok" } as const;

function budgetLine(e: BudgetEvaluation) {
  return {
    title: `Budget "${e.budget.name}": ${pct(e.pctUsed)} of ${money(e.budget.monthlyLimit)} used`,
    detail: `${e.scopeLabel}: ${money(e.mtd)} spent month-to-date, heading for ${money(e.forecast)} by month end (${pct(e.pctForecast)} of budget).`,
    tone: TONE[e.status],
  };
}

// Alerts are deduped by _id in the `alerts` collection. Anything not yet delivered is retried while it is still current.
// With `daily` (the scheduled run), the Settings recipients get one daily update even when nothing is new: their new
// alerts first, then month-to-date spend and every budget. Budgets with their own recipients still email only new alerts.
export async function runAlertChecks({ daily = false }: { daily?: boolean } = {}): Promise<AlertRunResult> {
  const bounds = await getBounds();
  if (!bounds) return { checkedThrough: null, spikesFound: 0, newAlerts: 0, emails: [] };
  const anchor = bounds.max;
  const { alerts } = await collections();
  const settings = await getSettings();
  const fallback = settings.recipients;
  const pending: PendingAlert[] = [];

  const spikes = await detectSpikes({ from: addDays(anchor, -(LOOKBACK_DAYS - 1)), to: anchor });
  for (const s of spikes) {
    pending.push({
      _id: `spike:${s.scope}:${s.key}:${ymd(s.day)}`,
      kind: "spike",
      subject: `${spikeName(s)} spiked ${pct(s.pctAbove)} on ${longDate(s.day)}`,
      detail: `${money(s.cost)} vs ${money(s.avg7)} 7-day average (+${money(s.delta)}). Threshold: ${pct(settings.spikeThreshold)} above average.`,
      recipients: fallback,
    });
  }

  const { evaluations } = await evaluateBudgets();
  const budgetSummary = evaluations.map(budgetLine);
  for (const e of evaluations) {
    const to = e.budget.emails.length ? e.budget.emails : fallback;
    for (const t of e.crossed) {
      pending.push({
        _id: `budget:${e.budget._id}:${e.month}:${t}`,
        kind: "budget",
        subject: `Budget "${e.budget.name}" reached ${pct(t)} (${money(e.mtd)} of ${money(e.budget.monthlyLimit)})`,
        detail: `${e.scopeLabel}: ${money(e.mtd)} spent month-to-date, ${pct(e.pctUsed)} of the ${money(e.budget.monthlyLimit)} monthly budget.`,
        recipients: to,
      });
    }
    if (e.forecast >= e.budget.monthlyLimit && e.mtd < e.budget.monthlyLimit) {
      pending.push({
        _id: `forecast:${e.budget._id}:${e.month}`,
        kind: "forecast",
        subject: `Budget "${e.budget.name}" is forecast to overrun: ${money(e.forecast)} vs ${money(e.budget.monthlyLimit)}`,
        detail: `${e.scopeLabel}: ${money(e.mtd)} spent so far; at the last 7 days' run rate the month ends at ${money(e.forecast)} (${pct(e.pctForecast)} of budget).`,
        recipients: to,
      });
    }
  }

  const existing = await alerts.find({ _id: { $in: pending.map((p) => p._id) } }).toArray();
  const done = new Set(existing.filter((a) => a.status === "sent").map((a) => a._id));
  const fresh = pending.filter((p) => !done.has(p._id));

  const groups = new Map<string, PendingAlert[]>();
  for (const p of fresh) {
    const k = [...p.recipients].sort().join(",");
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }

  const today = ymd(new Date());
  const dailyKey = [...fallback].sort().join(",");
  const claim = daily ? await claimDailyUpdate(today) : false;
  if (claim && !groups.has(dailyKey)) groups.set(dailyKey, []);

  const emails: AlertRunResult["emails"] = [];
  const docs: AlertDoc[] = [];
  for (const [key, items] of groups) {
    const isDaily = Boolean(claim) && key === dailyKey;
    const to = isDaily ? fallback : items[0].recipients;
    const alertLines = items.map((i) => ({ title: i.subject, detail: i.detail, tone: i.kind === "spike" ? ("bad" as const) : ("warn" as const) }));
    let subject: string;
    let message: ReturnType<typeof renderEmail>;
    if (isDaily) {
      const mtd = await getMonthToDate();
      const n = items.length;
      subject = `[Cloud costs] Daily update for ${longDate(today)}: ${n ? `${n} new alert${n === 1 ? "" : "s"}` : "no new alerts"}`;
      message = renderEmail({
        heading: n ? `${n} new cost alert${n === 1 ? "" : "s"}` : "No new cost alerts",
        intro: `Your daily update, based on billing data through ${longDate(anchor)}.`,
        items: [
          ...alertLines,
          ...(mtd
            ? [{ title: `Month-to-date spend: ${money(mtd.mtd)}`, detail: `${longDate(mtd.monthStart)} to ${longDate(mtd.anchor)}, heading for ${money(mtd.forecast)} by month end.`, tone: "info" as const }]
            : []),
          ...budgetSummary,
        ],
      });
    } else {
      subject = items.length === 1 ? `[Cloud cost alert] ${items[0].subject}` : `[Cloud cost alert] ${items.length} new alerts for ${longDate(anchor)}`;
      message = renderEmail({
        heading: items.length === 1 ? items[0].subject : `${items.length} new cost alerts`,
        intro: `Based on billing data through ${longDate(anchor)}.`,
        items: alertLines,
      });
    }
    const result = settings.alertsEnabled
      ? await sendEmail({ to, subject, ...message })
      : { status: "skipped" as const, error: "Email alerts are paused in Settings." };
    if (isDaily && claim && result.status !== "sent") await releaseDailyUpdate(today, claim.before);
    emails.push({ to, status: result.status, error: result.error, alerts: items.length, ...(isDaily ? { daily: true as const } : {}) });
    for (const i of items) docs.push({ ...i, status: result.status, error: result.error, createdAt: new Date() });
  }

  if (docs.length) {
    await alerts.bulkWrite(
      docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })),
      { ordered: false },
    );
  }
  const result = { checkedThrough: ymd(anchor), spikesFound: spikes.length, newAlerts: fresh.length, emails };
  const { meta } = await collections();
  await meta.replaceOne({ _id: "lastAlertRun" }, { at: new Date(), value: result }, { upsert: true });
  return result;
}

export async function getLastAlertRun() {
  const { meta } = await collections();
  const doc = await meta.findOne({ _id: "lastAlertRun" });
  return doc ? { at: doc.at, result: doc.value as AlertRunResult } : null;
}

export async function getAlertHistory(limit = 50) {
  const { alerts } = await collections();
  return alerts.find().sort({ createdAt: -1 }).limit(limit).toArray();
}
