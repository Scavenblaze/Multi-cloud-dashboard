import Link from "next/link";
import { RANGE_OPTIONS, type Filters } from "@/lib/queries";
import { PROVIDERS, PROVIDER_LABEL } from "@/lib/types";

function href(base: string, f: Filters, extra: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams();
  if (f.days !== 30) q.set("days", String(f.days));
  if (f.provider) q.set("provider", f.provider);
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

export function FilterBar({ base, filters, extra = {}, showProvider = true }: { base: string; filters: Filters; extra?: Record<string, string | undefined>; showProvider?: boolean }) {
  return (
    <div className="filters">
      {showProvider ? (
        <div className="seg" role="group" aria-label="Provider">
          <Link href={href(base, { ...filters, provider: null }, extra)} aria-current={filters.provider === null}>
            All clouds
          </Link>
          {PROVIDERS.map((p) => (
            <Link key={p} href={href(base, { ...filters, provider: p }, extra)} aria-current={filters.provider === p}>
              <span className="dot" style={{ background: `var(--${p})` }} aria-hidden />
              {PROVIDER_LABEL[p]}
            </Link>
          ))}
        </div>
      ) : null}
      <div className="seg" role="group" aria-label="Date range">
        {RANGE_OPTIONS.map((d) => (
          <Link key={d} href={href(base, { ...filters, days: d }, extra)} aria-current={filters.days === d}>
            {d}d
          </Link>
        ))}
      </div>
    </div>
  );
}
