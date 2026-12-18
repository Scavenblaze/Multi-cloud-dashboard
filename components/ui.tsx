import Link from "next/link";
import type { ReactNode } from "react";
import { PROVIDER_LABEL, type Provider } from "@/lib/types";

export type Tone = "ok" | "warn" | "bad" | "info";

const PATHS: Record<Tone, ReactNode> = {
  ok: <path d="M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm3.9 6.3-4.6 5a.9.9 0 0 1-1.3 0l-2-2.1a.9.9 0 1 1 1.3-1.2l1.3 1.4 4-4.3a.9.9 0 1 1 1.3 1.2Z" />,
  warn: <path d="M11.1 2.3a1.3 1.3 0 0 0-2.2 0L1.2 15.6A1.3 1.3 0 0 0 2.3 17.5h15.4a1.3 1.3 0 0 0 1.1-1.9L11.1 2.3ZM10 6.4c.5 0 .9.4.9.9v4.2a.9.9 0 0 1-1.8 0V7.3c0-.5.4-.9.9-.9Zm0 9.1a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z" />,
  bad: <path d="M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 3.8c.5 0 .9.4.9.9v4.6a.9.9 0 0 1-1.8 0V6.2c0-.5.4-.9.9-.9Zm0 9.8a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z" />,
  info: <path d="M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 4a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2Zm1.2 9.2H8.8a.8.8 0 0 1 0-1.6h.3V10h-.2a.8.8 0 0 1 0-1.6H10c.5 0 .9.4.9.9v3.8h.3a.8.8 0 0 1 0 1.6Z" />,
};

export function Icon({ tone }: { tone: Tone }) {
  return (
    <svg className={`ico tone-${tone}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      {PATHS[tone]}
    </svg>
  );
}

export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="status">
      <Icon tone={tone} />
      {children}
    </span>
  );
}

export function Pill({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`pill${tone ? ` ${tone}` : ""}`}>{children}</span>;
}

export function Notice({ tone, title, children, action }: { tone: Tone; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <Icon tone={tone} />
      <div style={{ flex: 1 }}>
        <strong>{title}</strong>
        {children ? <p>{children}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Tile({ label, value, sub, href, current }: { label: string; value: ReactNode; sub?: ReactNode; href?: string; current?: boolean }) {
  const body = (
    <>
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub ? <div className="tile-sub">{sub}</div> : null}
    </>
  );
  return href ? (
    <Link className="tile" href={href} aria-current={current}>
      {body}
    </Link>
  ) : (
    <div className="tile">{body}</div>
  );
}

export function Card({ title, subtitle, actions, flush, children }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; flush?: boolean; children: ReactNode }) {
  return (
    <section className={`card${flush ? " card-flush" : ""}`}>
      {title || actions ? (
        <div className="card-head">
          <div>
            {title ? <h2>{title}</h2> : null}
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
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

export function Placeholder({ height = 120 }: { height?: number }) {
  return <div className="placeholder" style={{ height }} aria-hidden />;
}

export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="tiles">
        {[0, 1, 2, 3].map((i) => (
          <Placeholder key={i} height={104} />
        ))}
      </div>
      <div className="stack">
        <Placeholder height={220} />
        <Placeholder height={360} />
      </div>
    </div>
  );
}

export function ProviderDot({ provider }: { provider: Provider }) {
  return <span className="dot" style={{ background: `var(--${provider})` }} aria-hidden />;
}

export function ProviderName({ provider }: { provider: Provider }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 7, whiteSpace: "nowrap" }}>
      <ProviderDot provider={provider} />
      {PROVIDER_LABEL[provider]}
    </span>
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

export function Sparkline({ values, width = 120, height = 28 }: { values: number[]; width?: number; height?: number }) {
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
