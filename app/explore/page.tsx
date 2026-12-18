import { Suspense } from "react";
import Link from "next/link";
import { DIMENSIONS, getBreakdown, parseFilters, type Dimension } from "@/lib/queries";
import { longDate, pct, signedPct, usd } from "@/lib/format";
import { PROVIDER_LABEL, prettyKey, type Provider } from "@/lib/types";
import { PageHead, PageSkeleton, Sparkline } from "@/components/ui";
import { FilterBar } from "@/components/FilterBar";
import { dataGuard } from "@/components/DataGuard";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function ExplorePage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Explore searchParams={searchParams} />
    </Suspense>
  );
}

async function Explore({ searchParams }: { searchParams: SP }) {
  const guard = await dataGuard();
  if (guard) return <><PageHead title="Explore" />{guard}</>;
  const sp = await searchParams;
  const f = parseFilters(sp);
  const dim: Dimension = typeof sp.by === "string" && sp.by in DIMENSIONS ? (sp.by as Dimension) : "service";
  const data = await getBreakdown(dim, f);
  if (!data) return null;
  const q = (by: string) => {
    const p = new URLSearchParams();
    p.set("by", by);
    if (f.days !== 30) p.set("days", String(f.days));
    if (f.provider) p.set("provider", f.provider);
    return `/explore?${p}`;
  };

  return (
    <>
      <PageHead title="Explore" description={`Cost grouped by ${DIMENSIONS[dim].label.toLowerCase()} · ${longDate(data.from)} – ${longDate(data.to)}`}>
        <FilterBar base="/explore" filters={f} extra={{ by: dim }} />
      </PageHead>
      <div className="seg" role="group" aria-label="Group by" style={{ marginBottom: 16 }}>
        {(Object.keys(DIMENSIONS) as Dimension[]).map((d) => (
          <Link key={d} href={q(d)} aria-current={d === dim}>
            {DIMENSIONS[d].label}
          </Link>
        ))}
      </div>
      <section className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{DIMENSIONS[dim].label}</th>
                <th className="num">Cost</th>
                <th className="num">Share</th>
                <th className="num">Daily avg</th>
                <th className="num" title="Last 7 days vs the 7 days before">Week over week</th>
                <th>Daily trend</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.key}>
                  <td>{dim === "provider" ? PROVIDER_LABEL[r.key as Provider] ?? r.key : prettyKey(r.key)}</td>
                  <td className="num">{usd(r.cost)}</td>
                  <td className="num muted">{pct(r.share, 1)}</td>
                  <td className="num">{usd(r.dailyAvg)}</td>
                  <td className={`num ${r.wow == null ? "muted" : r.wow > 0.05 ? "delta-up" : r.wow < -0.05 ? "delta-down" : ""}`}>
                    {r.wow == null ? "—" : signedPct(r.wow, 1)}
                  </td>
                  <td><Sparkline values={r.spark} /></td>
                </tr>
              ))}
              <tr>
                <td><strong>Total</strong></td>
                <td className="num"><strong>{usd(data.total)}</strong></td>
                <td className="num muted">100%</td>
                <td className="num">{usd(data.total / f.days)}</td>
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
