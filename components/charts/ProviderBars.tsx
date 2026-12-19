"use client";

import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PROVIDER_LABEL, type Provider } from "@/lib/types";
import { money } from "@/lib/format";

export interface ProviderBarRow {
  label: string;
  total: number;
  aws: number;
  gcp: number;
  azure: number;
}

interface TipProps {
  active?: boolean;
  payload?: { dataKey?: unknown; value?: unknown; payload?: ProviderBarRow }[];
}

function BarTooltip({ active, payload }: TipProps) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload as ProviderBarRow;
  const parts = (["aws", "gcp", "azure"] as Provider[]).filter((p) => row[p] > 0);
  return (
    <div className="tt">
      <div className="tt-title">{row.label}</div>
      {parts.map((p) => (
        <div className="tt-row" key={p}>
          <span className="k">
            <span className="tt-key" style={{ borderColor: `var(--${p})` }} />
            {PROVIDER_LABEL[p]}
          </span>
          <span className="v">{money(row[p])}</span>
        </div>
      ))}
      {parts.length > 1 ? (
        <div className="tt-row tt-total">
          <span className="k">Total</span>
          <span className="v">{money(row.total)}</span>
        </div>
      ) : null}
    </div>
  );
}

export function ProviderBars({ data, labelWidth = 130 }: { data: ProviderBarRow[]; labelWidth?: number }) {
  const max = Math.max(...data.map((d) => d.total), 1);
  // invisible segment after the stack that hosts the total label
  const rows = data.map((d) => ({ ...d, pad: max * 0.2 }));
  const height = Math.max(100, rows.length * 32);
  return (
    <div className="chart" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 4, bottom: 0, left: 0 }} barCategoryGap={7}>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="label" width={labelWidth} tickLine={false} axisLine={false} interval={0} />
          <Tooltip content={<BarTooltip />} cursor={{ fill: "var(--surface-2)" }} isAnimationActive={false} />
          {(["aws", "gcp", "azure"] as Provider[]).map((p) => (
            <Bar key={p} dataKey={p} stackId="a" fill={`var(--${p})`} stroke="var(--surface)" strokeWidth={1} isAnimationActive={false} />
          ))}
          <Bar dataKey="pad" stackId="a" fill="transparent" isAnimationActive={false}>
            <LabelList dataKey="total" position="insideLeft" formatter={(v) => money(Number(v), { compact: true })} style={{ fill: "var(--text)", fontSize: 12, fontWeight: 600 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
