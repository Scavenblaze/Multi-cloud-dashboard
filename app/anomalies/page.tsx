import { Suspense } from "react";
import Link from "next/link";
import { detectSpikes, getScopeKeys, getScopeSeries, getSpikeDrivers, SCOPE_LABEL, type SpikeScope } from "@/lib/anomalies";
import { getSettings } from "@/lib/settings";
import { spikeName } from "@/lib/alerts";
import { getBounds, parseFilters } from "@/lib/queries";
import { addDays, ymd } from "@/lib/dates";
import { longDate, pct, money } from "@/lib/format";
import { PROVIDER_LABEL, prettyKey, type Provider } from "@/lib/types";
import { Card, Icon, PageHead, PageSkeleton, Status } from "@/components/ui";
import { FilterBar } from "@/components/FilterBar";
import { SelectNav } from "@/components/SelectNav";
import { dataGuard } from "@/components/DataGuard";
import { SpikeChart } from "@/components/charts/SpikeChart";

type SP = Promise<Record<string, string | string[] | undefined>>;
const SCOPES: SpikeScope[] = ["total", "provider", "team", "service"];
const SCOPE_PLURAL: Record<SpikeScope, string> = { total: "All clouds combined", provider: "A cloud", team: "A team", service: "A service" };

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
  if (scope === "team") return `Team ${key}`;
  return prettyKey(key);
}

async function Anomalies({ searchParams }: { searchParams: SP }) {
  const guard = await dataGuard();
  if (guard) return <><PageHead title="Spikes" />{guard}</>;
  const sp = await searchParams;
  const f = parseFilters({ ...sp, days: sp.days ?? "90" });
  const scope: SpikeScope = SCOPES.includes(sp.scope as SpikeScope) ? (sp.scope as SpikeScope) : "total";
  const keys = await getScopeKeys(scope);
  const key = typeof sp.key === "string" && keys.includes(sp.key) ? sp.key : keys[0];
  const bounds = (await getBounds())!;
  const from = addDays(bounds.max, -(f.days - 1));

  const [series, spikes, { spikeThreshold, spikeMinDelta }] = await Promise.all([getScopeSeries(scope, key, f.days), detectSpikes({ from, to: bounds.max }), getSettings()]);
  const drivers = await getSpikeDrivers([...new Set(spikes.map((s) => s.day.getTime()))].map((t) => new Date(t)));
  const link = (s: SpikeScope, k?: string) => {
    const p = new URLSearchParams({ scope: s });
    if (k && s !== "total") p.set("key", k);
    if (f.days !== 90) p.set("days", String(f.days));
    return `/anomalies?${p}`;
  };
  const flagged = series.filter((d) => d.spike).length;

  return (
    <>
      <PageHead
        title="Spikes"
        description={`A day counts as a spike when it costs more than ${pct(spikeThreshold)} above the average of the 7 days before it, and at least ${money(spikeMinDelta)} more. You can change both in Settings.`}
      >
        <FilterBar base="/anomalies" filters={{ ...f, provider: null }} extra={{ scope, key: scope === "total" ? undefined : key }} showProvider={false} defaultDays={90} />
      </PageHead>

      <div className="stack">
        <Card
          title={`${keyLabel(scope, key)}: daily cost`}
          subtitle={flagged ? `${flagged} spike day${flagged === 1 ? "" : "s"} in the last ${f.days} days, marked in red` : `No spikes in the last ${f.days} days`}
        >
          <div className="actions" style={{ marginBottom: 16, alignItems: "flex-end", justifyContent: "space-between" }}>
            <div className="actions" style={{ alignItems: "flex-end" }}>
              <SelectNav
                label="Look at"
                value={scope}
                options={SCOPES.map((s) => ({ value: s, label: SCOPE_PLURAL[s], href: link(s) }))}
              />
              {scope !== "total" ? (
                <SelectNav
                  label={SCOPE_LABEL[scope]}
                  value={key}
                  options={keys.map((k) => ({ value: k, label: keyLabel(scope, k), href: link(scope, k) }))}
                />
              ) : null}
            </div>
            <div className="legend">
              <span><span className="line-key" style={{ borderColor: "var(--accent)" }} />Daily cost</span>
              <span><span className="line-key" style={{ borderColor: "var(--text-2)", borderTopStyle: "dashed" }} />7-day average</span>
              <span><span className="line-key" style={{ borderColor: "var(--critical)", borderTopStyle: "dotted" }} />Spike line (+{pct(spikeThreshold)})</span>
            </div>
          </div>
          <SpikeChart data={series} />
        </Card>

        <Card flush title="All spikes" subtitle="Every scope, newest first. Likely cause is the service that rose most above its own normal that day.">
          {spikes.length === 0 ? (
            <div className="all-clear"><Icon tone="ok" />No spikes in this period.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>What spiked</th>
                    <th className="num">That day</th>
                    <th className="num">Usual</th>
                    <th className="num">Increase</th>
                    <th>Likely cause</th>
                  </tr>
                </thead>
                <tbody>
                  {spikes.map((s) => {
                    const cause = (drivers.get(ymd(s.day)) ?? []).filter((d) => d.delta >= 1)[0];
                    return (
                      <tr key={`${s.scope}${s.key}${s.day.toISOString()}`}>
                        <td style={{ whiteSpace: "nowrap" }}>{longDate(s.day)}</td>
                        <td>
                          <Link href={link(s.scope, s.key)} style={{ color: "inherit" }}><Status tone="bad">{spikeName(s)}</Status></Link>
                          <div className="small faint" style={{ marginLeft: 21 }}>{SCOPE_LABEL[s.scope]}</div>
                        </td>
                        <td className="num">{money(s.cost)}</td>
                        <td className="num muted">{money(s.avg7)}</td>
                        <td className="num"><span className="up-bad">+{pct(s.pctAbove)}</span><div className="small faint">+{money(s.delta)}</div></td>
                        <td className="small muted">{s.scope === "service" || !cause ? "—" : `${prettyKey(cause.key)} (+${money(cause.delta)})`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
