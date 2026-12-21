import { Link } from "react-router";
import { RANGE_OPTIONS } from "@/lib/labels";
import type { Filters } from "@/lib/queries";
import { PROVIDERS, PROVIDER_LABEL } from "@/lib/types";

export function filterHref(base: string, f: Filters, extra: Record<string, string | undefined> = {}, defaultDays = 30) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  if (f.provider) q.set("provider", f.provider);
  if (f.days !== defaultDays) q.set("days", String(f.days));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

export function FilterBar({
  base,
  filters,
  extra = {},
  showProvider = true,
  defaultDays = 30,
}: {
  base: string;
  filters: Filters;
  extra?: Record<string, string | undefined>;
  showProvider?: boolean;
  defaultDays?: number;
}) {
  return (
    <div className="filters">
      {showProvider ? (
        <div className="filter">
          <span className="filter-label">Cloud</span>
          <div className="seg" role="group" aria-label="Cloud">
            <Link to={filterHref(base, { ...filters, provider: null }, extra, defaultDays)} aria-current={filters.provider === null}>
              All
            </Link>
            {PROVIDERS.map((p) => (
              <Link key={p} to={filterHref(base, { ...filters, provider: p }, extra, defaultDays)} aria-current={filters.provider === p}>
                <span className="dot" style={{ background: `var(--${p})` }} aria-hidden />
                {PROVIDER_LABEL[p]}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
      <div className="filter">
        <span className="filter-label">Period</span>
        <div className="seg" role="group" aria-label="Period">
          {RANGE_OPTIONS.map((d) => (
            <Link key={d} to={filterHref(base, { ...filters, days: d }, extra, defaultDays)} aria-current={filters.days === d}>
              {d} days
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
