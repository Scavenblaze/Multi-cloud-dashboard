import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { longDate, pct, money } from "@/lib/format";
import type { BudgetsView } from "@/server/views";
import { Card, Icon, Notice, PageHead, Pill, Status } from "../components/ui";
import { DataGuard } from "../components/DataGuard";
import { RunAlertsButton, SubmitButton } from "../components/ActionButtons";
import { BudgetForm } from "../components/BudgetForm";
import { deleteBudgetAction } from "../actions";
import { load } from "../api";

type Budget = Extract<BudgetsView, { guard: null }>["budgets"][number];

export const budgetsLoader = ({ request }: LoaderFunctionArgs) => load<BudgetsView>("/api/budgets", request);

function summary(e: Budget) {
  if (e.status === "over") return { tone: "bad" as const, label: "Over budget", text: `${money(e.mtd - e.monthlyLimit)} over the limit already.` };
  if (e.forecast >= e.monthlyLimit)
    return { tone: "warn" as const, label: "Likely to go over", text: `At this pace the month ends around ${money(e.forecast)}, ${money(e.forecast - e.monthlyLimit)} over.` };
  if (e.crossed.length) return { tone: "warn" as const, label: `Past ${pct(Math.max(...e.crossed))}`, text: `Forecast ${money(e.forecast)}, still under the limit.` };
  return { tone: "ok" as const, label: "On track", text: `Forecast ${money(e.forecast)}, leaving ${money(e.monthlyLimit - e.forecast)} spare.` };
}

function BudgetCard({ e, canEdit }: { e: Budget; canEdit: boolean }) {
  const s = summary(e);
  const fill = s.tone === "bad" ? "var(--critical)" : s.tone === "warn" ? "var(--warning)" : "var(--good)";
  const scale = Math.max(1, e.pctForecast) * 1.04;
  const at = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
  return (
    <section className="card">
      <div className="card-head" style={{ marginBottom: 10 }}>
        <div>
          <h2>{e.name}</h2>
          <p>{e.scopeLabel}</p>
        </div>
        <Status tone={s.tone}>{s.label}</Status>
      </div>
      <div style={{ fontSize: 24, fontWeight: 650, letterSpacing: "-0.02em" }}>
        {money(e.mtd)} <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>of {money(e.monthlyLimit)}</span>
      </div>
      <div
        className="meter"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={e.monthlyLimit}
        aria-valuenow={Math.round(e.mtd)}
        aria-label={`${pct(e.pctUsed)} of budget used, forecast ${pct(e.pctForecast)}`}
      >
        <div className="meter-fill" style={{ width: at(e.pctUsed), background: fill }} />
        <div className="meter-mark" style={{ left: at(1), background: "var(--text-2)" }} title="Limit" />
        <div className="meter-mark" style={{ left: at(e.pctForecast), background: "var(--text)", width: 3 }} title="Forecast" />
      </div>
      <div className="meter-legend">
        <span>{pct(e.pctUsed)} used</span>
        <span>Forecast {pct(e.pctForecast)}</span>
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>{s.text}</p>
      <div className="small faint" style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--border)", display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.alertsTo}</span>
        {canEdit ? (
          <form action={deleteBudgetAction}>
            <input type="hidden" name="id" value={e.id} />
            <SubmitButton className="btn btn-link small" pendingText="Removing…">Remove</SubmitButton>
          </form>
        ) : null}
      </div>
    </section>
  );
}

export function BudgetsPage() {
  const data = useLoaderData<BudgetsView>();
  if (data.guard) return <><PageHead title="Budgets & alerts" /><DataGuard guard={data} /></>;
  const { isAdmin, anchor, budgets, history, teams, emailConfigured, alertsEnabled, budgetWarnAt } = data;

  return (
    <>
      <PageHead
        title="Budgets & alerts"
        description={`Monthly limits and how this month is tracking${anchor ? ` (data through ${longDate(anchor)})` : ""}. Checks run every morning and email anything new.`}
      >
        {isAdmin ? <RunAlertsButton /> : null}
      </PageHead>

      <div className="stack">
        {emailConfigured && !alertsEnabled ? (
          <Notice tone="info" title="Email alerts are paused" action={<Link className="btn btn-sm" to="/settings">Resume</Link>}>
            Alerts are still detected and listed below, but nobody is emailed until you turn them back on in Settings.
          </Notice>
        ) : null}
        {!emailConfigured ? (
          <Notice tone="warn" title="Email alerts are off" action={<Link className="btn btn-sm" to="/settings">Set up email</Link>}>
            Alerts are still detected and listed below, but nobody is emailed.
          </Notice>
        ) : null}

        {budgets.length ? (
          <>
            <div className="grid grid-3">
              {budgets.map((e) => <BudgetCard key={e.id} e={e} canEdit={isAdmin} />)}
            </div>
            <div className="legend small">
              <span><span className="swatch" style={{ background: "var(--good)" }} />Spent so far</span>
              <span><span className="line-key" style={{ borderColor: "var(--text-2)", width: 2, height: 12, borderTop: 0, borderLeft: "2px solid var(--text-2)" }} />Limit</span>
              <span><span className="line-key" style={{ width: 3, height: 12, borderTop: 0, borderLeft: "3px solid var(--text)" }} />Month-end forecast (this month so far plus the last 7 days&apos; daily average for each remaining day)</span>
            </div>
          </>
        ) : (
          <div className="card empty" style={{ padding: 32 }}>
            <h2>No budgets yet</h2>
            <p>Add one below to get warned before a cloud, a team or the whole company overspends.</p>
          </div>
        )}

        {isAdmin ? (
          <Card title="Add a budget">
            <BudgetForm teams={teams} warnAt={budgetWarnAt} />
          </Card>
        ) : (
          <p className="hint" style={{ marginTop: 0 }}>Only admins can add or remove budgets.</p>
        )}

        <Card flush title="Alert history" subtitle="Each spike or budget warning is emailed once. Anything that couldn't be sent is retried on the next check.">
          {history.length === 0 ? (
            <div className="all-clear"><Icon tone="ok" />No alerts yet.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>When</th><th>Alert</th><th>Email</th></tr>
                </thead>
                <tbody>
                  {history.map((a) => (
                    <tr key={a.id}>
                      <td className="muted" style={{ whiteSpace: "nowrap" }}>
                        {longDate(a.createdAt)}
                        <div className="small faint">{a.createdAt.toISOString().slice(11, 16)} UTC</div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                          <Pill tone={a.kind === "spike" ? "bad" : "warn"}>{a.kind === "spike" ? "Spike" : a.kind === "forecast" ? "Forecast" : "Budget"}</Pill>
                          <span>{a.subject}</span>
                        </div>
                        <div className="small muted" style={{ marginTop: 4 }}>{a.detail}</div>
                      </td>
                      <td style={{ minWidth: 200 }}>
                        {a.status === "sent" ? (
                          <Status tone="ok">Sent</Status>
                        ) : a.status === "failed" ? (
                          <Status tone="bad">Failed</Status>
                        ) : (
                          <Status tone="warn">Not sent</Status>
                        )}
                        <div className="small faint" style={{ marginTop: 2 }}>{a.note}</div>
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
