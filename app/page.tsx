import { Suspense } from "react";
import Link from "next/link";
import { getMonthToDate, getOverview, parseFilters } from "@/lib/queries";
import { detectSpikes } from "@/lib/anomalies";
import { getRecommendations } from "@/lib/recommendations";
import { spikeName } from "@/lib/alerts";
import { addDays } from "@/lib/dates";
import { longDate, pct, shortDate, signedPct, usd } from "@/lib/format";
import { PROVIDERS, PROVIDER_LABEL } from "@/lib/types";
import { Card, PageHead, PageSkeleton, ProviderLegend, Status, Tile } from "@/components/ui";
import { FilterBar } from "@/components/FilterBar";
import { dataGuard } from "@/components/DataGuard";
import { DailyCostChart } from "@/components/charts/DailyCostChart";
import { ProviderBars } from "@/components/charts/ProviderBars";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function OverviewPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <Suspense fallback={<PageSkeleton />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Overview({ searchParams }: { searchParams: SP }) {
  const guard = await dataGuard();
  if (guard) return <><PageHead title="Overview" />{guard}</>;
  const f = parseFilters(await searchParams);
  const [o, mtd, recs] = await Promise.all([getOverview(f), getMonthToDate(f.provider), getRecommendations()]);
  if (!o || !mtd) return null;
  const spikes = (await detectSpikes({ from: addDays(o.to, -6), to: o.to, scopes: ["total", "provider", "team"] })).filter(
    (s) => !f.provider || s.scope !== "provider" || s.key === f.provider,
  );
  const savings = recs.items.filter((r) => !f.provider || r.provider === f.provider).reduce((a, r) => a + r.monthlySavings, 0);
  const providers = f.provider ? [f.provider] : PROVIDERS;
  const change = o.previous ? o.total / o.previous - 1 : null;

  return (
    <>
      <PageHead
        title="Overview"
        description={`${f.provider ? PROVIDER_LABEL[f.provider] : "All clouds"} · ${longDate(o.from)} – ${longDate(o.to)} (latest billing day)`}
      >
        <FilterBar base="/" filters={f} />
      </PageHead>

      <div className="tiles">
        <Tile
          label={`Spend, last ${f.days} days`}
          value={usd(o.total)}
          sub={
            change == null ? (
              "No full prior period to compare"
            ) : (
              <>
                <span className={change > 0 ? "delta-up" : "delta-down"}>{signedPct(change, 1)}</span> vs previous {f.days} days
              </>
            )
          }
        />
        <Tile label="Month to date" value={usd(mtd.mtd)} sub={`Forecast ${usd(mtd.forecast)} by month end`} />
        <Tile
          label="Cost spikes, last 7 days"
          value={spikes.length}
          sub={spikes.length ? <Status tone="bad">Needs a look</Status> : <Status tone="ok">None detected</Status>}
        />
        <Tile label="Potential savings" value={`${usd(savings)}/mo`} sub={<Link href="/recommendations">{recs.items.length} recommendations</Link>} />
        <Tile label="Untagged spend" value={pct(o.total ? o.untagged / o.total : 0, 1)} sub={`${usd(o.untagged)} with no team tag`} />
      </div>

      <div className="stack">
        <Card title="Daily cost by provider" subtitle="Net of credits and discounts" actions={<ProviderLegend providers={providers} />}>
          <DailyCostChart data={o.daily} providers={providers} />
          <details className="data-table">
            <summary>Show data table</summary>
            <div className="table-wrap" style={{ maxHeight: 320 }}>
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
                      {providers.map((p) => <td key={p} className="num">{usd(d[p], { cents: true })}</td>)}
                      <td className="num">{usd(d.total, { cents: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </Card>

        <div className="grid grid-2">
          <Card title="Cost by team tag" subtitle="From team / owner tags and labels" actions={<ProviderLegend providers={providers} />}>
            <ProviderBars data={o.byTeam.map((t) => ({ label: t.team, total: t.total, aws: t.aws, gcp: t.gcp, azure: t.azure }))} labelWidth={92} />
          </Card>
          <Card title="Top services" subtitle="Normalized across providers" actions={<ProviderLegend providers={providers} />}>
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
          </Card>
        </div>

        <div className="grid grid-2">
          <Card title="By provider">
            <table>
              <thead>
                <tr><th>Provider</th><th className="num">Cost</th><th className="num">Share</th><th className="num">Daily avg</th></tr>
              </thead>
              <tbody>
                {o.byProvider.filter((p) => !f.provider || p.provider === f.provider).map((p) => (
                  <tr key={p.provider}>
                    <td><span className="legend"><span><span className="swatch" style={{ background: `var(--${p.provider})` }} />{PROVIDER_LABEL[p.provider]}</span></span></td>
                    <td className="num">{usd(p.cost)}</td>
                    <td className="num">{pct(o.total ? p.cost / o.total : 0, 1)}</td>
                    <td className="num">{usd(p.cost / f.days)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="spacer" />
            <h3 className="muted" style={{ fontWeight: 500, marginBottom: 6 }}>By category</h3>
            <table>
              <tbody>
                {o.byCategory.map((c) => (
                  <tr key={c.category}>
                    <td style={{ textTransform: "capitalize" }}>{c.category}</td>
                    <td className="num">{usd(c.cost)}</td>
                    <td className="num muted">{pct(o.total ? c.cost / o.total : 0, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Recent spikes" subtitle="Days more than 40% above their trailing 7-day average" actions={<Link href="/anomalies" className="small">All anomalies →</Link>}>
            {spikes.length === 0 ? (
              <Status tone="ok">No spikes in the last 7 days of data</Status>
            ) : (
              <table>
                <thead>
                  <tr><th>Day</th><th>What</th><th className="num">Cost</th><th className="num">vs 7-day avg</th></tr>
                </thead>
                <tbody>
                  {spikes.map((s) => (
                    <tr key={`${s.scope}${s.key}${s.day.toISOString()}`}>
                      <td className="muted">{shortDate(s.day)}</td>
                      <td><Status tone="bad">{spikeName(s)}</Status></td>
                      <td className="num">{usd(s.cost)}</td>
                      <td className="num">{signedPct(s.pctAbove)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
