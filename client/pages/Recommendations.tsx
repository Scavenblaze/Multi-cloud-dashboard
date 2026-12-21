import { Link, useLoaderData, useSearchParams, type LoaderFunctionArgs } from "react-router";
import { REC_LABEL, type RecType } from "@/lib/labels";
import { fixCommand } from "@/lib/fixes";
import { money } from "@/lib/format";
import type { RecommendationsView } from "@/server/views";
import { Card, PageHead, Pill, ProviderName, Tile, type GlyphName } from "../components/ui";
import { CopyButton } from "../components/CopyButton";
import { DataGuard } from "../components/DataGuard";
import { load } from "../api";

const TYPES = Object.keys(REC_LABEL) as RecType[];
const TILE_ICON: Record<RecType, GlyphName> = { "idle-vm": "power", "unattached-disk": "disk", oversized: "gauge" };

type Rules = Extract<RecommendationsView, { guard: null }>["rules"];

const why = (rules: Rules): Record<RecType, string> => ({
  "idle-vm": `Running, but averaged under ${rules.idleAvgCpu}% CPU and never passed ${rules.idleMaxCpu}% in 14 days.`,
  oversized: `Averaged under ${rules.oversizedAvgCpu}% CPU and peaked under ${rules.oversizedMaxCpu}%, so half the size would still have headroom.`,
  "unattached-disk": "Still billed every day, but not attached to any machine.",
});

export const recommendationsLoader = ({ request }: LoaderFunctionArgs) => load<RecommendationsView>("/api/recommendations", request);

export function RecommendationsPage() {
  const data = useLoaderData<RecommendationsView>();
  const [params] = useSearchParams();
  if (data.guard) return <><PageHead title="Recommendations" /><DataGuard guard={data} /></>;
  const { items, inventoryCount, rules } = data;
  const type = params.get("type");
  const filter = TYPES.includes(type as RecType) ? (type as RecType) : null;
  const WHY = why(rules);
  const total = items.reduce((a, r) => a + r.monthlySavings, 0);
  const of = (t: RecType) => items.filter((r) => r.type === t);
  const shown = filter ? of(filter) : items;

  return (
    <>
      <PageHead
        title="Recommendations"
        description="Resources you're paying for but barely using, ranked by how much you'd save. Savings are based on what each one actually cost over the last 30 days."
      />
      {inventoryCount === 0 ? (
        <div className="card empty">
          <h2>Upload a resource inventory to get recommendations</h2>
          <p>
            Billing exports don&apos;t say how busy a machine is or whether a disk is attached, so this page needs a short
            utilization file too. The sample data includes one, and the Import page shows its columns.
          </p>
          <Link className="btn btn-primary" to="/import">Go to Import</Link>
        </div>
      ) : (
        <>
          <div className="tiles">
            <Tile label="All recommendations" icon="coins" accent="green" value={`${money(total)}/mo`} sub={`${items.length} items · ${money(total * 12)} a year`} href="/recommendations" current={!filter} />
            {TYPES.map((t) => (
              <Tile
                key={t}
                label={`${REC_LABEL[t]}s`}
                icon={TILE_ICON[t]}
                accent="blue"
                value={`${money(of(t).reduce((a, r) => a + r.monthlySavings, 0))}/mo`}
                sub={`${of(t).length} found`}
                href={`/recommendations?type=${t}`}
                current={filter === t}
              />
            ))}
          </div>

          <Card flush title={filter ? `${REC_LABEL[filter]}s` : "Everything we found"} subtitle={filter ? WHY[filter] : "Open “How to fix” for the exact command to run."}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Why</th>
                    <th>What to do</th>
                    <th className="num">Costs now</th>
                    <th className="num">You save</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r._id}>
                      <td style={{ minWidth: 220 }}>
                        <div className="strong">{r.name}</div>
                        <div className="small muted" style={{ marginTop: 2 }}>
                          <ProviderName provider={r.provider} /> · {r.size} · team {r.team}
                        </div>
                      </td>
                      <td style={{ minWidth: 220 }}>
                        <Pill tone={r.type === "unattached-disk" ? "warn" : r.type === "idle-vm" ? "bad" : "info"}>{REC_LABEL[r.type]}</Pill>
                        <div className="small muted" style={{ marginTop: 6 }}>
                          {r.type === "unattached-disk"
                            ? "Not attached to any machine"
                            : `CPU ${r.avgCpuPct}% average, ${r.maxCpuPct}% peak · ${r.vcpus} vCPU`}
                        </div>
                      </td>
                      <td style={{ minWidth: 300 }}>
                        <div>{r.action}</div>
                        <details className="disclosure" style={{ marginTop: 6 }}>
                          <summary>How to fix</summary>
                          <div className="cmd-wrap">
                            <pre className="cmd">{fixCommand(r)}</pre>
                            <CopyButton text={fixCommand(r)} />
                          </div>
                          {r.type === "unattached-disk" ? <p className="hint">The snapshot keeps a cheap backup in case the disk is needed again.</p> : null}
                          {r.type === "oversized" ? <p className="hint">The machine restarts during the resize. Do it in a maintenance window.</p> : null}
                        </details>
                      </td>
                      <td className="num muted">{money(r.monthlyCost)}/mo</td>
                      <td className="num"><span className="strong" style={{ color: "var(--good-text)" }}>{money(r.monthlySavings)}/mo</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
