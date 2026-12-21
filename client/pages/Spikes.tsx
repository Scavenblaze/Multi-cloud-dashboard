import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { SCOPE_LABEL, spikeName, type SpikeScope } from "@/lib/labels";
import { longDate, pct, money } from "@/lib/format";
import { PROVIDER_LABEL, prettyKey, type Provider } from "@/lib/types";
import type { SpikesView } from "@/server/views";
import { Card, Icon, PageHead, Status } from "../components/ui";
import { FilterBar } from "../components/FilterBar";
import { SelectNav } from "../components/SelectNav";
import { DataGuard } from "../components/DataGuard";
import { SpikeChart } from "../components/charts/SpikeChart";
import { load } from "../api";

const SCOPES: SpikeScope[] = ["total", "provider", "team", "service"];
const SCOPE_PLURAL: Record<SpikeScope, string> = { total: "All clouds combined", provider: "A cloud", team: "A team", service: "A service" };

export const spikesLoader = ({ request }: LoaderFunctionArgs) => load<SpikesView>(`/api/spikes${new URL(request.url).search}`, request);

function keyLabel(scope: SpikeScope, key: string) {
  if (scope === "total") return "All clouds";
  if (scope === "provider") return PROVIDER_LABEL[key as Provider] ?? key;
  if (scope === "team") return `Team ${key}`;
  return prettyKey(key);
}

export function SpikesPage() {
  const data = useLoaderData<SpikesView>();
  if (data.guard) return <><PageHead title="Spikes" /><DataGuard guard={data} /></>;
  const { days, scope, key, keys, series, spikes, spikeThreshold, spikeMinDelta } = data;
  const link = (s: SpikeScope, k?: string) => {
    const p = new URLSearchParams({ scope: s });
    if (k && s !== "total") p.set("key", k);
    if (days !== 90) p.set("days", String(days));
    return `/anomalies?${p}`;
  };
  const flagged = series.filter((d) => d.spike).length;

  return (
    <>
      <PageHead
        title="Spikes"
        description={`A day counts as a spike when it costs more than ${pct(spikeThreshold)} above the average of the 7 days before it, and at least ${money(spikeMinDelta)} more. You can change both in Settings.`}
      >
        <FilterBar base="/anomalies" filters={{ days, provider: null }} extra={{ scope, key: scope === "total" ? undefined : key }} showProvider={false} defaultDays={90} />
      </PageHead>

      <div className="stack">
        <Card
          title={`${keyLabel(scope, key)}: daily cost`}
          subtitle={flagged ? `${flagged} spike day${flagged === 1 ? "" : "s"} in the last ${days} days, marked in red` : `No spikes in the last ${days} days`}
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
                  {spikes.map((s) => (
                    <tr key={`${s.scope}${s.key}${s.day.toISOString()}`}>
                      <td style={{ whiteSpace: "nowrap" }}>{longDate(s.day)}</td>
                      <td>
                        <Link to={link(s.scope, s.key)} style={{ color: "inherit" }}><Status tone="bad">{spikeName(s)}</Status></Link>
                        <div className="small faint" style={{ marginLeft: 21 }}>{SCOPE_LABEL[s.scope]}</div>
                      </td>
                      <td className="num">{money(s.cost)}</td>
                      <td className="num muted">{money(s.avg7)}</td>
                      <td className="num"><span className="up-bad">+{pct(s.pctAbove)}</span><div className="small faint">+{money(s.delta)}</div></td>
                      <td className="small muted">{s.cause ? `${prettyKey(s.cause.key)} (+${money(s.cause.delta)})` : "—"}</td>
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
