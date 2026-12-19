import { Suspense } from "react";
import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { DIMENSIONS, getBreakdown, parseFilters, type Dimension } from "@/lib/queries";
import { longDate, pct, signedPct, money } from "@/lib/format";
import { PROVIDER_LABEL, prettyKey, type Provider } from "@/lib/types";
import { Card, PageHead, PageSkeleton, Sparkline } from "@/components/ui";
import { FilterBar, filterHref } from "@/components/FilterBar";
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
  if (guard) return <><PageHead title="Explore costs" />{guard}</>;
  const sp = await searchParams;
  const { defaultDays } = await getSettings();
  const f = parseFilters(sp, defaultDays);
  const dim: Dimension = typeof sp.by === "string" && Object.hasOwn(DIMENSIONS, sp.by) ? (sp.by as Dimension) : "service";
  const data = await getBreakdown(dim, f);
  if (!data) return null;
  const label = (k: string) => (dim === "provider" ? PROVIDER_LABEL[k as Provider] ?? k : dim === "category" ? k[0].toUpperCase() + k.slice(1) : prettyKey(k));

  return (
    <>
      <PageHead title="Explore costs" description={`Break spending down any way you like. ${longDate(data.from)} to ${longDate(data.to)}.`}>
        <FilterBar base="/explore" filters={f} extra={{ by: dim }} defaultDays={defaultDays} />
      </PageHead>
      <div className="filter" style={{ marginBottom: 20 }}>
        <span className="filter-label">Group by</span>
        <div className="seg" role="group" aria-label="Group by">
          {(Object.keys(DIMENSIONS) as Dimension[]).map((d) => (
            <Link key={d} href={filterHref("/explore", f, { by: d }, defaultDays)} aria-current={d === dim}>
              {DIMENSIONS[d].label}
            </Link>
          ))}
        </div>
      </div>
      <Card flush>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{DIMENSIONS[dim].label}</th>
                <th className="num">Cost</th>
                <th className="num">Share</th>
                <th className="num">Per day</th>
                <th className="num" title="Last 7 days compared with the 7 days before">This week vs last</th>
                <th>Trend</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.key}>
                  <td>{label(r.key)}</td>
                  <td className="num strong">{money(r.cost)}</td>
                  <td className="num muted">{pct(r.share, 1)}</td>
                  <td className="num muted">{money(r.dailyAvg)}</td>
                  <td className={`num ${r.wow == null ? "faint" : r.wow > 0.05 ? "up-bad" : r.wow < -0.05 ? "down-good" : "muted"}`}>
                    {r.wow == null ? "—" : signedPct(r.wow, 1)}
                  </td>
                  <td style={{ paddingTop: 6, paddingBottom: 4 }}><Sparkline values={r.spark} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="num">{money(data.total)}</td>
                <td className="num muted">100%</td>
                <td className="num muted">{money(data.total / f.days)}</td>
                <td />
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </>
  );
}
