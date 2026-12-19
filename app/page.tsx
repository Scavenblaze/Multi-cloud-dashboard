import { Suspense } from "react";
import Link from "next/link";
import { getMonthToDate, getOverview, parseFilters } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import { getAttention } from "@/lib/attention";
import { spikeName } from "@/lib/alerts";
import { REC_LABEL } from "@/lib/recommendations";
import { longDate, pct, shortDate, money } from "@/lib/format";
import { PROVIDERS, PROVIDER_LABEL } from "@/lib/types";
import { Card, Delta, Icon, PageHead, PageSkeleton, ProviderLegend, ProviderName, Tile, type Tone } from "@/components/ui";
import { FilterBar } from "@/components/FilterBar";
import { dataGuard } from "@/components/DataGuard";
import { DailyCostChart } from "@/components/charts/DailyCostChart";
import { ProviderBars } from "@/components/charts/ProviderBars";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function OverviewPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

interface AttentionItem {
  tone: Tone;
  title: string;
  detail: string;
  href: string;
  action: string;
}

async function Overview({ searchParams }: { searchParams: SP }) {
  const guard = await dataGuard();
  if (guard) return <><PageHead title="Overview" />{guard}</>;
  const { defaultDays } = await getSettings();
  const f = parseFilters(await searchParams, defaultDays);
  const [o, mtd, att] = await Promise.all([getOverview(f), getMonthToDate(f.provider), getAttention()]);
  if (!o || !mtd || !att) return null;
  const providers = f.provider ? [f.provider] : PROVIDERS;
  const change = o.previous ? o.total / o.previous - 1 : null;

  const items: AttentionItem[] = [];
  for (const s of att.spikes.slice(0, 4)) {
    items.push({
      tone: "bad",
      title: `${spikeName(s)} spent ${pct(s.pctAbove)} more than usual on ${shortDate(s.day)}`,
      detail: `${money(s.cost)} against a typical ${money(s.avg7)} a day`,
      href: `/anomalies?scope=${s.scope}${s.scope === "total" ? "" : `&key=${encodeURIComponent(s.key)}`}`,
      action: "Investigate",
    });
  }
  for (const b of att.budgets) {
    const over = b.status === "over";
    items.push({
      tone: over ? "bad" : "warn",
      title: over ? `${b.budget.name} is over budget` : `${b.budget.name} is on track to go over budget`,
      detail: `${money(b.mtd)} of ${money(b.budget.monthlyLimit)} spent this month · forecast ${money(b.forecast)}`,
      href: "/budgets",
      action: "View budget",
    });
  }
  if (att.recs.length) {
    const top = att.recs[0];
    items.push({
      tone: "info",
      title: `${att.recs.length} ways to save ${money(att.savings)} a month`,
      detail: `Biggest: ${top.name}, ${REC_LABEL[top.type].toLowerCase().replace("vm", "VM")} (${money(top.monthlySavings)}/mo)`,
      href: "/recommendations",
      action: "See savings",
    });
  }
  if (att.untaggedShare > 0.02) {
    items.push({
      tone: "warn",
      title: `${pct(att.untaggedShare, 1)} of spend has no team tag`,
      detail: `${money(att.untagged)} in the last 30 days can't be assigned to a team`,
      href: "/explore?by=team",
      action: "Find it",
    });
  }
  if (!att.emailOn) {
    items.push({ tone: "info", title: "Email alerts are off", detail: "Spikes and budget breaches only show here until email is set up", href: "/settings", action: "Set up" });
  }

  return (
    <>
      <PageHead
        title="Overview"
        description={`What ${f.provider ? PROVIDER_LABEL[f.provider] : "AWS, Google Cloud and Azure"} cost you from ${longDate(o.from)} to ${longDate(o.to)}. Billing data usually lags a day.`}
      >
        <FilterBar base="/" filters={f} defaultDays={defaultDays} />
      </PageHead>

      <div className="tiles">
        <Tile
          label={`Spent in the last ${f.days} days`}
          icon="wallet"
          accent="violet"
          value={money(o.total)}
          sub={
            change == null ? (
              "Not enough history to compare"
            ) : (
              <>
                <Delta change={change} /> vs the {f.days} days before
              </>
            )
          }
        />
        <Tile label="Spent this month" icon="calendar" accent="blue" value={money(mtd.mtd)} sub={`${mtd.elapsed} of ${mtd.daysInMonth} days so far`} />
        <Tile label="Month-end forecast" icon="trend" accent="amber" value={money(mtd.forecast)} sub="Based on the last 7 days' run rate" />
        <Tile label="Potential savings" icon="coins" accent="green" value={`${money(att.savings)}/mo`} sub={`${att.recs.length} recommendations →`} href="/recommendations" />
      </div>

      <div className="stack">
        <Card flush title="Needs attention" subtitle="Things worth a look, most urgent first">
          {items.length ? (
            <ul className="attention">
              {items.map((i) => (
                <li key={i.title}>
                  <span className={`badge badge-${i.tone}`}><Icon tone={i.tone} /></span>
                  <div>
                    <div className="title">{i.title}</div>
                    <div className="detail">{i.detail}</div>
                  </div>
                  <Link className="btn btn-sm go" href={i.href}>{i.action}</Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="all-clear"><span className="badge badge-ok"><Icon tone="ok" /></span>Nothing needs attention. No spikes, and every budget is on track.</div>
          )}
        </Card>

        <Card flush title="Daily cost" subtitle="Stacked by cloud, net of credits and discounts" actions={<ProviderLegend providers={providers} />}>
          <div style={{ padding: "0 20px 12px" }}>
            <DailyCostChart data={o.daily} providers={providers} />
          </div>
          <details className="disclosure table-toggle">
            <summary>Show as table</summary>
            <div className="table-wrap" style={{ maxHeight: 340, margin: "0 -20px -16px" }}>
              <table>
                <thead>
                  <tr>
                    <th>Day</th>
                    {providers.map((p) => <th key={p} className="num">{PROVIDER_LABEL[p]}</th>)}
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {[...o.daily].reverse().map((d) => (
                    <tr key={d.day}>
                      <td>{longDate(d.day)}</td>
                      {providers.map((p) => <td key={p} className="num">{money(d[p], { paise: true })}</td>)}
                      <td className="num strong">{money(d.total, { paise: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </Card>

        <div className="grid grid-2 grid-stretch">
          <Card title="By team" subtitle="From each resource's team tag or label" actions={<Link className="small" href="/explore?by=team">Details →</Link>}>
            <ProviderBars data={o.byTeam.map((t) => ({ label: t.team, total: t.total, aws: t.aws, gcp: t.gcp, azure: t.azure }))} labelWidth={92} />
            <div style={{ marginTop: 12 }}><ProviderLegend providers={providers} /></div>
            <div className="card-fill">
              <table className="compact-table">
                <thead>
                  <tr><th>Team</th><th className="num">Share</th><th className="num">Per day</th><th className="num">vs previous {f.days} days</th></tr>
                </thead>
                <tbody>
                  {o.byTeam.map((t) => (
                    <tr key={t.team}>
                      <td className={t.team === "untagged" ? "muted" : undefined}>{t.team}</td>
                      <td className="num">{pct(o.total ? t.total / o.total : 0, 1)}</td>
                      <td className="num muted">{money(t.total / f.days)}</td>
                      <td className="num">{t.previous == null ? <span className="faint">—</span> : t.previous ? <Delta change={t.total / t.previous - 1} /> : <span className="faint">New</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Top services" subtitle="The 12 most expensive services across clouds" actions={<Link className="small" href="/explore?by=service">All services →</Link>}>
            <ProviderBars
              data={o.byService.map((s) => ({
                label: s.service,
                total: s.cost,
                aws: s.provider === "aws" ? s.cost : 0,
                gcp: s.provider === "gcp" ? s.cost : 0,
                azure: s.provider === "azure" ? s.cost : 0,
              }))}
              labelWidth={124}
            />
            <div style={{ marginTop: 12 }}><ProviderLegend providers={providers} /></div>
          </Card>
        </div>

        <div className="grid grid-2">
          <Card flush title="By cloud">
            <table>
              <thead>
                <tr><th>Cloud</th><th className="num">Cost</th><th className="num">Share</th><th className="num">Per day</th></tr>
              </thead>
              <tbody>
                {o.byProvider.filter((p) => !f.provider || p.provider === f.provider).map((p) => (
                  <tr key={p.provider}>
                    <td><ProviderName provider={p.provider} /></td>
                    <td className="num">{money(p.cost)}</td>
                    <td className="num muted">{pct(o.total ? p.cost / o.total : 0, 1)}</td>
                    <td className="num muted">{money(p.cost / f.days)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card flush title="By category" subtitle="Services grouped by what they do">
            <table>
              <thead>
                <tr><th>Category</th><th className="num">Cost</th><th className="num">Share</th></tr>
              </thead>
              <tbody>
                {o.byCategory.map((c) => (
                  <tr key={c.category}>
                    <td style={{ textTransform: "capitalize" }}>{c.category}</td>
                    <td className="num">{money(c.cost)}</td>
                    <td className="num muted">{pct(o.total ? c.cost / o.total : 0, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </div>
    </>
  );
}
