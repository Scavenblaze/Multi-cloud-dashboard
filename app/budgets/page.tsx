import { Suspense } from "react";
import { evaluateBudgets, type BudgetEvaluation } from "@/lib/budgets";
import { getAlertHistory } from "@/lib/alerts";
import { emailConfigured, defaultRecipients } from "@/lib/email";
import { collections } from "@/lib/mongodb";
import { longDate, pct, usd } from "@/lib/format";
import { Callout, Card, PageHead, PageSkeleton, Status } from "@/components/ui";
import { dataGuard } from "@/components/DataGuard";
import { RunAlertsButton, SubmitButton } from "@/components/ActionButtons";
import { BudgetForm } from "@/components/BudgetForm";
import { deleteBudgetAction } from "@/app/actions";

export default function BudgetsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Budgets />
    </Suspense>
  );
}

function BudgetStatus({ e }: { e: BudgetEvaluation }) {
  if (e.status === "over") return <Status tone="bad">Over budget</Status>;
  if (e.status === "at-risk") return <Status tone="warn">{e.crossed.length ? `Passed ${pct(Math.max(...e.crossed))}` : "Forecast over"}</Status>;
  return <Status tone="ok">On track</Status>;
}

async function Budgets() {
  const guard = await dataGuard();
  if (guard) return <><PageHead title="Budgets & alerts" />{guard}</>;
  const [{ evaluations, anchor }, history, teams] = await Promise.all([
    evaluateBudgets(),
    getAlertHistory(),
    collections().then((c) => c.costs.distinct("team")),
  ]);
  const recipients = defaultRecipients();

  return (
    <>
      <PageHead
        title="Budgets & alerts"
        description={anchor ? `Month to date through ${longDate(anchor)}. Checks run daily via Vercel Cron and email new spikes and budget breaches.` : undefined}
      >
        <RunAlertsButton />
      </PageHead>

      <div className="stack">
        {!emailConfigured() ? (
          <Callout tone="warn" title="Email delivery is not configured">
            Alerts are still detected and logged below. To send them, set RESEND_API_KEY and ALERT_EMAIL_FROM (and ALERT_EMAIL_TO for
            spike alerts) in the Vercel project&apos;s environment variables.
          </Callout>
        ) : recipients.length === 0 ? (
          <Callout tone="warn" title="No default recipients">Set ALERT_EMAIL_TO so spike alerts have somewhere to go.</Callout>
        ) : null}

        {evaluations.length > 0 ? (
        <div className="grid grid-3">
          {evaluations.map((e) => {
            const fillColor = e.status === "over" ? "var(--critical)" : e.status === "at-risk" ? "var(--warning)" : "var(--good)";
            const scale = Math.max(1, e.pctForecast) * 1.05;
            return (
              <section className="card" key={e.budget._id}>
                <div className="card-head">
                  <div>
                    <h2>{e.budget.name}</h2>
                    <p>{e.scopeLabel}</p>
                  </div>
                  <BudgetStatus e={e} />
                </div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                  <span style={{ fontSize: 22, fontWeight: 650 }}>{usd(e.mtd)}</span>
                  <span className="muted">of {usd(e.budget.monthlyLimit)}</span>
                </div>
                <div
                  className="meter"
                  role="meter"
                  aria-valuemin={0}
                  aria-valuemax={e.budget.monthlyLimit}
                  aria-valuenow={Math.round(e.mtd)}
                  aria-label={`${e.budget.name}: ${pct(e.pctUsed)} used, forecast ${pct(e.pctForecast)}`}
                >
                  <div className="meter-fill" style={{ width: `${Math.min(100, (e.pctUsed / scale) * 100)}%`, background: fillColor }} />
                  <div className="meter-limit" style={{ left: `${(1 / scale) * 100}%` }} title="Budget limit" />
                  <div className="meter-forecast" style={{ left: `${Math.min(99.5, (e.pctForecast / scale) * 100)}%` }} title="Forecast" />
                </div>
                <div className="small muted" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span>{pct(e.pctUsed)} used</span>
                  <span>
                    Forecast <strong style={{ color: e.forecast > e.budget.monthlyLimit ? "var(--critical)" : "var(--text)" }}>{usd(e.forecast)}</strong> ({pct(e.pctForecast)})
                  </span>
                </div>
                <div className="small muted" style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {e.budget.emails.length ? e.budget.emails.join(", ") : recipients.length ? `→ ${recipients.join(", ")}` : "No recipients"}
                  </span>
                  <form action={deleteBudgetAction}>
                    <input type="hidden" name="id" value={e.budget._id} />
                    <SubmitButton className="btn btn-sm" pendingText="…">Delete</SubmitButton>
                  </form>
                </div>
              </section>
            );
          })}
        </div>
        ) : null}
        {evaluations.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No budgets yet. Add one below.</p>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            Bar: month-to-date spend · dotted line: budget limit · solid marker: month-end forecast (MTD + last 7 days&apos; average × days left).
          </p>
        )}

        <Card title="Add a budget">
          <BudgetForm teams={teams.filter((t) => t !== "untagged").sort()} />
        </Card>

        <Card title="Alert history" subtitle="Each spike or threshold is notified once; failed sends retry on the next run.">
          {history.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>No alerts yet. Run the checks to evaluate the latest data.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>When</th><th>Type</th><th>Alert</th><th>Delivery</th></tr>
                </thead>
                <tbody>
                  {history.map((a) => (
                    <tr key={a._id}>
                      <td className="muted" style={{ whiteSpace: "nowrap" }}>{a.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC</td>
                      <td><span className="badge">{a.kind}</span></td>
                      <td>
                        <div>{a.subject}</div>
                        <div className="small muted">{a.detail}</div>
                      </td>
                      <td>
                        {a.status === "sent" ? (
                          <Status tone="ok">Sent to {a.recipients.join(", ")}</Status>
                        ) : a.status === "failed" ? (
                          <Status tone="bad">Failed <span className="small muted" style={{ fontWeight: 400 }}>{a.error}</span></Status>
                        ) : (
                          <Status tone="warn">Not sent <span className="small muted" style={{ fontWeight: 400, whiteSpace: "normal" }}>{a.error}</span></Status>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
