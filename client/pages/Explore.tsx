import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { longDate, pct, signedPct, money } from "@/lib/format";
import { PROVIDER_LABEL, prettyKey, type Provider } from "@/lib/types";
import type { ExploreView } from "@/server/views";
import { Card, PageHead, Sparkline } from "../components/ui";
import { FilterBar, filterHref } from "../components/FilterBar";
import { DataGuard } from "../components/DataGuard";
import { load } from "../api";

export const exploreLoader = ({ request }: LoaderFunctionArgs) => load<ExploreView>(`/api/explore${new URL(request.url).search}`, request);

export function ExplorePage() {
  const data = useLoaderData<ExploreView>();
  if (data.guard) return <><PageHead title="Explore costs" /><DataGuard guard={data} /></>;
  const { filters: f, defaultDays, dim, dimensions, breakdown } = data;
  const dimLabel = dimensions.find((d) => d.key === dim)?.label ?? dim;
  const label = (k: string) => (dim === "provider" ? PROVIDER_LABEL[k as Provider] ?? k : dim === "category" ? k[0].toUpperCase() + k.slice(1) : prettyKey(k));

  return (
    <>
      <PageHead title="Explore costs" description={`Break spending down any way you like. ${longDate(breakdown.from)} to ${longDate(breakdown.to)}.`}>
        <FilterBar base="/explore" filters={f} extra={{ by: dim }} defaultDays={defaultDays} />
      </PageHead>
      <div className="filter" style={{ marginBottom: 20 }}>
        <span className="filter-label">Group by</span>
        <div className="seg" role="group" aria-label="Group by">
          {dimensions.map((d) => (
            <Link key={d.key} to={filterHref("/explore", f, { by: d.key }, defaultDays)} aria-current={d.key === dim}>
              {d.label}
            </Link>
          ))}
        </div>
      </div>
      <Card flush>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{dimLabel}</th>
                <th className="num">Cost</th>
                <th className="num">Share</th>
                <th className="num">Per day</th>
                <th className="num" title="Last 7 days compared with the 7 days before">This week vs last</th>
                <th>Trend</th>
              </tr>
            </thead>
            <tbody>
              {breakdown.rows.map((r) => (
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
                <td className="num">{money(breakdown.total)}</td>
                <td className="num muted">100%</td>
                <td className="num muted">{money(breakdown.total / f.days)}</td>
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
