import { collections } from "./mongodb";
import { addDays, ymd } from "./dates";
import { detectSpikes, SPIKE_THRESHOLD, type Spike } from "./anomalies";
import { evaluateBudgets } from "./budgets";
import { defaultRecipients, sendEmail } from "./email";
import { longDate, pct, usd } from "./format";
import { getBounds } from "./queries";
import { PROVIDER_LABEL, prettyKey, type AlertDoc, type Provider } from "./types";

const LOOKBACK_DAYS = Number(process.env.ALERT_LOOKBACK_DAYS ?? 3);

export function spikeName(s: Pick<Spike, "scope" | "key">) {
  if (s.scope === "total") return "Total cloud spend";
  if (s.scope === "provider") return PROVIDER_LABEL[s.key as Provider] ?? s.key;
  if (s.scope === "team") return `Team ${s.key}`;
  return prettyKey(s.key);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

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
  emails: { to: string[]; status: string; error: string | null; alerts: number }[];
}

// Alerts are deduped by _id in the `alerts` collection; only failed sends are retried.
export async function runAlertChecks(): Promise<AlertRunResult> {
  const bounds = await getBounds();
  if (!bounds) return { checkedThrough: null, spikesFound: 0, newAlerts: 0, emails: [] };
  const anchor = bounds.max;
  const { alerts } = await collections();
  const fallback = defaultRecipients();
  const pending: PendingAlert[] = [];

  const spikes = await detectSpikes({ from: addDays(anchor, -(LOOKBACK_DAYS - 1)), to: anchor });
  for (const s of spikes) {
    pending.push({
      _id: `spike:${s.scope}:${s.key}:${ymd(s.day)}`,
      kind: "spike",
      subject: `${spikeName(s)} spiked ${pct(s.pctAbove)} on ${longDate(s.day)}`,
      detail: `${usd(s.cost)} vs ${usd(s.avg7)} 7-day average (+${usd(s.delta)}). Threshold: ${pct(SPIKE_THRESHOLD)} above average.`,
      recipients: fallback,
    });
  }

  const { evaluations } = await evaluateBudgets();
  for (const e of evaluations) {
    const to = e.budget.emails.length ? e.budget.emails : fallback;
    for (const t of e.crossed) {
      pending.push({
        _id: `budget:${e.budget._id}:${e.month}:${t}`,
        kind: "budget",
        subject: `Budget "${e.budget.name}" reached ${pct(t)} (${usd(e.mtd)} of ${usd(e.budget.monthlyLimit)})`,
        detail: `${e.scopeLabel}: ${usd(e.mtd)} spent month-to-date, ${pct(e.pctUsed)} of the ${usd(e.budget.monthlyLimit)} monthly budget.`,
        recipients: to,
      });
    }
    if (e.forecast >= e.budget.monthlyLimit && e.mtd < e.budget.monthlyLimit) {
      pending.push({
        _id: `forecast:${e.budget._id}:${e.month}`,
        kind: "forecast",
        subject: `Budget "${e.budget.name}" is forecast to overrun: ${usd(e.forecast)} vs ${usd(e.budget.monthlyLimit)}`,
        detail: `${e.scopeLabel}: ${usd(e.mtd)} spent so far; at the last 7 days' run rate the month ends at ${usd(e.forecast)} (${pct(e.pctForecast)} of budget).`,
        recipients: to,
      });
    }
  }

  const existing = await alerts.find({ _id: { $in: pending.map((p) => p._id) } }).toArray();
  const done = new Set(existing.filter((a) => a.status !== "failed").map((a) => a._id));
  const fresh = pending.filter((p) => !done.has(p._id));

  const groups = new Map<string, PendingAlert[]>();
  for (const p of fresh) {
    const k = [...p.recipients].sort().join(",");
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }

  const emails: AlertRunResult["emails"] = [];
  const docs: AlertDoc[] = [];
  for (const [, items] of groups) {
    const to = items[0].recipients;
    const subject =
      items.length === 1 ? `[Cloud cost alert] ${items[0].subject}` : `[Cloud cost alert] ${items.length} new alerts for ${longDate(anchor)}`;
    const text = items.map((i) => `• ${i.subject}\n  ${i.detail}`).join("\n\n");
    const html = `<div style="font-family:system-ui,sans-serif;max-width:640px">
      <h2 style="margin:0 0 12px">Cloud cost alerts</h2>
      <p style="color:#666;margin:0 0 16px">Billing data through ${esc(longDate(anchor))}.</p>
      ${items
        .map(
          (i) => `<div style="border:1px solid #e7e7e7;border-left:4px solid ${i.kind === "spike" ? "#dc3c3d" : "#fbb315"};padding:12px 14px;margin:0 0 10px;border-radius:6px">
          <div style="font-weight:600">${esc(i.subject)}</div><div style="color:#444;margin-top:4px">${esc(i.detail)}</div></div>`,
        )
        .join("")}
      ${process.env.APP_URL ? `<p><a href="${esc(process.env.APP_URL)}">Open the dashboard</a></p>` : ""}
    </div>`;
    const result = await sendEmail({ to, subject, html, text });
    emails.push({ to, status: result.status, error: result.error, alerts: items.length });
    for (const i of items) docs.push({ ...i, status: result.status, error: result.error, createdAt: new Date() });
  }

  if (docs.length) {
    await alerts.bulkWrite(
      docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })),
      { ordered: false },
    );
  }
  return { checkedThrough: ymd(anchor), spikesFound: spikes.length, newAlerts: fresh.length, emails };
}

export async function getAlertHistory(limit = 50) {
  const { alerts } = await collections();
  return alerts.find().sort({ createdAt: -1 }).limit(limit).toArray();
}
