import { Suspense } from "react";
import Link from "next/link";
import { detectSpikes, getScopeKeys, getScopeSeries, getSpikeDrivers, SCOPE_LABEL, SPIKE_MIN_DELTA, SPIKE_THRESHOLD, type SpikeScope } from "@/lib/anomalies";
import { spikeName } from "@/lib/alerts";
import { getBounds, parseFilters } from "@/lib/queries";
import { addDays, ymd } from "@/lib/dates";
import { longDate, pct, signedPct, usd } from "@/lib/format";
import { PROVIDER_LABEL, prettyKey, type Provider } from "@/lib/types";
import { Card, PageHead, PageSkeleton, Status } from "@/components/ui";
import { FilterBar } from "@/components/FilterBar";
import { dataGuard } from "@/components/DataGuard";
import { SpikeChart } from "@/components/charts/SpikeChart";

type SP = Promise<Record<string, string | string[] | undefined>>;
const SCOPES: SpikeScope[] = ["total", "provider", "team", "service"];

export default function AnomaliesPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Anomalies searchParams={searchParams} />
    </Suspense>
  );
}

function keyLabel(scope: SpikeScope, key: string) {
  if (scope === "total") return "All clouds";
  if (scope === "provider") return PROVIDER_LABEL[key as Provider] ?? key;
  return prettyKey(key);
}

async function Anomalies({ searchParams }: { searchParams: SP }) {
  const guard = await dataGuard();
  if (guard) return <><PageHead title="Anomalies" />{guard}</>;
  const sp = await searchParams;
  const f = parseFilters({ ...sp, days: sp.days ?? "90" });
  const scope: SpikeScope = SCOPES.includes(sp.scope as SpikeScope) ? (sp.scope as SpikeScope) : "total";
  const keys = await getScopeKeys(scope);
  const key = typeof sp.key === "string" && keys.includes(sp.key) ? sp.key : keys[0];
  const bounds = (await getBounds())!;
  const from = addDays(bounds.max, -(f.days - 1));

  const [series, spikes] = await Promise.all([getScopeSeries(scope, key, f.days), detectSpikes({ from, to: bounds.max })]);
  const drivers = await getSpikeDrivers([...new Set(spikes.map((s) => s.day.getTime()))].map((t) => new Date(t)));
  const link = (s: SpikeScope, k?: string) => {
    const p = new URLSearchParams({ scope: s });
    if (k) p.set("key", k);
    if (f.days !== 90) p.set("days", String(f.days));
    return `/anomalies?${p}`;
  };
  const flagged = series.filter((d) => d.spike).length;

  return (
    <>
      <PageHead
        title="Anomalies"
        description={`A day is flagged when it costs more than ${pct(SPIKE_THRESHOLD)} above its trailing 7-day average (and at least $${SPIKE_MIN_DELTA} more).`}
      >
        <FilterBar base="/anomalies" filters={{ ...f, provider: null }} extra={{ scope, key: scope === "total" ? undefined : key }} showProvider={false} />
      </PageHead>

      <div className="stack">
        <Card
          title={`${keyLabel(scope, key)}: daily cost vs 7-day average`}
          subtitle={`${flagged} spike day${flagged === 1 ? "" : "s"} in the last ${f.days} days`}
          actions={
            <div className="legend">
              <span><span className="line-key" style={{ borderColor: "var(--accent)" }} />Daily cost</span>
              <span><span className="line-key dashed" style={{ borderColor: "var(--text-2)" }} />7-day average</span>
              <span><span className="line-key dashed" style={{ borderColor: "var(--critical)", borderTopStyle: "dotted" }} />Threshold (+{pct(SPIKE_THRESHOLD)})</span>
              <span><span className="dot" style={{ background: "var(--critical)" }} />Spike</span>
            </div>
          }
        >
          <div className="actions" style={{ marginBottom: 12 }}>
            <div className="seg" role="group" aria-label="Scope">
              {SCOPES.map((s) => (
                <Link key={s} href={link(s)} aria-current={s === scope}>{SCOPE_LABEL[s]}</Link>
              ))}
            </div>
            {scope !== "total" ? (
              <div className="seg" role="group" aria-label={SCOPE_LABEL[scope]} style={{ flexWrap: "wrap" }}>
                {keys.slice(0, 14).map((k) => (
                  <Link key={k} href={link(scope, k)} aria-current={k === key}>{keyLabel(scope, k)}</Link>
                ))}
              </div>
            ) : null}
          </div>
          <SpikeChart data={series} />
        </Card>

        <Card title="Detected spikes" subtitle="Across all scopes. Likely drivers are the services that rose most versus their own baseline that day.">
          {spikes.length === 0 ? (
            <Status tone="ok">No spikes in this period.</Status>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Scope</th>
                    <th>What</th>
                    <th className="num">Cost</th>
                    <th className="num">7-day avg</th>
                    <th className="num">Above avg</th>
                    <th>Likely drivers</th>
                  </tr>
                </thead>
                <tbody>
                  {spikes.map((s) => (
                    <tr key={`${s.scope}${s.key}${s.day.toISOString()}`}>
                      <td style={{ whiteSpace: "nowrap" }}>{longDate(s.day)}</td>
                      <td className="muted">{SCOPE_LABEL[s.scope]}</td>
                      <td>
                        <Link href={link(s.scope, s.key)}><Status tone="bad">{spikeName(s)}</Status></Link>
                      </td>
                      <td className="num">{usd(s.cost)}</td>
                      <td className="num muted">{usd(s.avg7)}</td>
                      <td className="num">{signedPct(s.pctAbove)} <span className="muted">(+{usd(s.delta)})</span></td>
                      <td className="small muted">
                        {(drivers.get(ymd(s.day)) ?? [])
                          .filter((d) => s.scope !== "service" && d.delta >= 1)
                          .map((d) => `${prettyKey(d.key)} +${usd(d.delta)}`)
                          .join(" · ") || "—"}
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
