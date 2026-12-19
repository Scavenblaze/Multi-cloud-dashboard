"use client";

import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { money, shortDate, longDate, signedPct } from "@/lib/format";
import type { SeriesPoint } from "@/lib/anomalies";

type Row = SeriesPoint & { spikeCost: number | null };

interface TipProps {
  active?: boolean;
  label?: string | number;
  payload?: { payload?: Row }[];
}

function SpikeTooltip({ active, payload, label }: TipProps) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as Row;
  return (
    <div className="tt">
      <div className="tt-title">{longDate(String(label))}</div>
      <div className="tt-row">
        <span className="k"><span className="tt-key" style={{ borderColor: "var(--accent)" }} />Daily cost</span>
        <span className="v">{money(p.cost)}</span>
      </div>
      <div className="tt-row">
        <span className="k"><span className="tt-key" style={{ borderColor: "var(--text-2)", borderTopStyle: "dashed" }} />7-day average</span>
        <span className="v">{p.avg7 == null ? "—" : money(p.avg7)}</span>
      </div>
      <div className="tt-row">
        <span className="k"><span className="tt-key" style={{ borderColor: "var(--critical)", borderTopStyle: "dotted" }} />Spike threshold</span>
        <span className="v">{p.threshold == null ? "—" : money(p.threshold)}</span>
      </div>
      {p.avg7 ? (
        <div className="tt-row tt-total">
          <span className="k">{p.spike ? "⚠ Spike" : "vs average"}</span>
          <span className="v">{signedPct(p.cost / p.avg7 - 1)}</span>
        </div>
      ) : null}
    </div>
  );
}

function SpikeMarker(props: { cx?: number; cy?: number }) {
  if (props.cx == null || props.cy == null) return <g />;
  return (
    <g>
      <circle cx={props.cx} cy={props.cy} r={6} fill="var(--critical)" stroke="var(--surface)" strokeWidth={2} />
      <path d={`M${props.cx} ${props.cy - 3}v3.2`} stroke="#fff" strokeWidth={1.6} strokeLinecap="round" />
      <circle cx={props.cx} cy={props.cy + 2.6} r={0.9} fill="#fff" />
    </g>
  );
}

export function SpikeChart({ data }: { data: SeriesPoint[] }) {
  const rows: Row[] = data.map((d) => ({ ...d, spikeCost: d.spike ? d.cost : null }));
  return (
    <div className="chart" style={{ height: 300 }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 12, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" tickFormatter={shortDate} minTickGap={28} tickLine={false} />
          <YAxis tickFormatter={(v) => money(v, { compact: true })} width={56} axisLine={false} tickLine={false} />
          <Tooltip content={<SpikeTooltip />} cursor={{ strokeWidth: 1 }} isAnimationActive={false} />
          <Line type="monotone" dataKey="threshold" stroke="var(--critical)" strokeWidth={1.5} strokeDasharray="2 4" dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="avg7" stroke="var(--text-2)" strokeWidth={1.5} strokeDasharray="6 4" dot={false} activeDot={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="cost" stroke="var(--accent)" strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />
          <Scatter dataKey="spikeCost" shape={<SpikeMarker />} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
