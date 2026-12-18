import type { ReactNode } from "react";
import { PROVIDER_LABEL, type Provider } from "@/lib/types";

export function ProviderDot({ provider }: { provider: Provider }) {
  return <span className="dot" style={{ background: `var(--${provider})` }} aria-hidden />;
}

export function ProviderBadge({ provider }: { provider: Provider }) {
  return (
    <span className="badge">
      <ProviderDot provider={provider} />
      {PROVIDER_LABEL[provider]}
    </span>
  );
}

const ICONS = {
  ok: (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm3.2 5.3-3.8 4.2a.75.75 0 0 1-1.1 0L4.8 9a.75.75 0 1 1 1.1-1l1 1.1 3.2-3.6a.75.75 0 1 1 1.1 1Z" />
    </svg>
  ),
  warn: (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8.9 1.6a1 1 0 0 0-1.8 0L.6 13.4A1 1 0 0 0 1.5 15h13a1 1 0 0 0 .9-1.6L8.9 1.6ZM8 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 5Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z" />
    </svg>
  ),
  bad: (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 3a.75.75 0 0 1 .75.75v4a.75.75 0 0 1-1.5 0v-4A.75.75 0 0 1 8 4Zm0 8.2a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z" />
    </svg>
  ),
};

export function Status({ tone, children }: { tone: "ok" | "warn" | "bad"; children: ReactNode }) {
  return (
    <span className={`status status-${tone}`}>
      {ICONS[tone]}
      {children}
    </span>
  );
}

export function Callout({ tone, title, children }: { tone: "ok" | "warn" | "bad"; title: ReactNode; children?: ReactNode }) {
  return (
    <div className={`callout ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <span className={`status-${tone}`} style={{ display: "contents" }}>
        {ICONS[tone]}
      </span>
      <div>
        <strong>{title}</strong>
        {children ? <p>{children}</p> : null}
      </div>
    </div>
  );
}

export function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub ? <div className="tile-sub">{sub}</div> : null}
    </div>
  );
}

export function Card({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function PageHead({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function Skeleton({ height = 120, style }: { height?: number; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ height, ...style }} aria-hidden />;
}

export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="tiles">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={92} />
        ))}
      </div>
      <Skeleton height={340} />
      <div className="spacer" />
      <div className="grid grid-2">
        <Skeleton height={300} />
        <Skeleton height={300} />
      </div>
    </div>
  );
}

export function ProviderLegend({ providers = ["aws", "gcp", "azure"] as Provider[] }) {
  return (
    <div className="legend" aria-label="Legend">
      {providers.map((p) => (
        <span key={p}>
          <span className="swatch" style={{ background: `var(--${p})` }} />
          {PROVIDER_LABEL[p]}
        </span>
      ))}
    </div>
  );
}

export function Sparkline({ values, width = 110, height = 26 }: { values: number[]; width?: number; height?: number }) {
  if (!values.length) return null;
  const max = Math.max(...values, 1e-9);
  const step = width / Math.max(values.length - 1, 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily trend">
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
