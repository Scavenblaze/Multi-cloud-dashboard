import { Suspense } from "react";
import Link from "next/link";
import { getRecommendations, REC_LABEL, RULES, type RecType } from "@/lib/recommendations";
import { usd } from "@/lib/format";
import { Card, PageHead, PageSkeleton, ProviderBadge, Tile } from "@/components/ui";
import { dataGuard } from "@/components/DataGuard";

export default function RecommendationsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Recommendations />
    </Suspense>
  );
}

async function Recommendations() {
  const guard = await dataGuard();
  if (guard) return <><PageHead title="Recommendations" />{guard}</>;
  const { items, inventoryCount } = await getRecommendations();
  const total = items.reduce((a, r) => a + r.monthlySavings, 0);
  const byType = (t: RecType) => items.filter((r) => r.type === t);

  return (
    <>
      <PageHead
        title="Recommendations"
        description="Cuts ranked by monthly savings, estimated from each resource's actual billed cost over the last 30 days."
      />
      {inventoryCount === 0 ? (
        <div className="card empty">
          <h2>Upload a resource inventory to get recommendations</h2>
          <p>
            Billing exports don&apos;t include CPU usage or disk attachment, so rightsizing needs a utilization snapshot
            (<code>provider, resource_id, resource_type, size, vcpus, state, attached_to, avg_cpu_pct_14d, max_cpu_pct_14d</code>).
            The sample data includes one.
          </p>
          <Link className="btn btn-primary" href="/import">Go to Import</Link>
        </div>
      ) : (
        <>
          <div className="tiles">
            <Tile label="Potential savings" value={`${usd(total)}/mo`} sub={`${usd(total * 12)} a year`} />
            {(Object.keys(REC_LABEL) as RecType[]).map((t) => (
              <Tile key={t} label={`${REC_LABEL[t]}s`} value={byType(t).length} sub={`${usd(byType(t).reduce((a, r) => a + r.monthlySavings, 0))}/mo`} />
            ))}
          </div>
          <Card
            title="All recommendations"
            subtitle={`Idle: avg CPU < ${RULES.idleAvgCpu}% and peak < ${RULES.idleMaxCpu}% over 14 days · Oversized: avg < ${RULES.oversizedAvgCpu}%, peak < ${RULES.oversizedMaxCpu}%, ≥ ${RULES.oversizedMinVcpus} vCPUs (one size down ≈ 50% saving) · Unattached disks: billed but not attached to any VM`}
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Resource</th>
                    <th>Provider</th>
                    <th>Team</th>
                    <th>Evidence</th>
                    <th>Action</th>
                    <th className="num">Current cost</th>
                    <th className="num">Saving</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => (
                    <tr key={r._id}>
                      <td><span className="badge">{REC_LABEL[r.type]}</span></td>
                      <td>
                        <div>{r.name}</div>
                        <div className="muted small">{r.size} · {r.region}</div>
                      </td>
                      <td><ProviderBadge provider={r.provider} /></td>
                      <td className="muted">{r.team}</td>
                      <td className="small">
                        {r.type === "unattached-disk"
                          ? "Not attached to any instance"
                          : `CPU avg ${r.avgCpuPct}% · peak ${r.maxCpuPct}%${r.avgMemPct != null ? ` · mem ${r.avgMemPct}%` : ""} · ${r.vcpus} vCPU`}
                      </td>
                      <td>{r.action}</td>
                      <td className="num muted">{usd(r.monthlyCost)}/mo</td>
                      <td className="num"><strong>{usd(r.monthlySavings)}/mo</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {items.some((r) => r.billedDays === 0) ? (
              <p className="small muted">Resources with no matching billing rows show $0; check that the inventory&apos;s resource IDs match the billing export.</p>
            ) : null}
          </Card>
        </>
      )}
    </>
  );
}
