"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PROVIDER_LABEL, type Provider } from "@/lib/types";
import { money, shortDate, longDate } from "@/lib/format";
import type { DayPoint } from "@/lib/queries";

interface TipProps {
  active?: boolean;
  label?: string | number;
  payload?: { dataKey?: unknown; value?: unknown; payload?: DayPoint }[];
}

function DailyTooltip({ active, payload, label }: TipProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as DayPoint;
  const rows = [...payload].reverse();
  return (
    <div className="tt">
      <div className="tt-title">{longDate(String(label))}</div>
      {rows.map((r) => (
        <div className="tt-row" key={String(r.dataKey)}>
          <span className="k">
            <span className="tt-key" style={{ borderColor: `var(--${String(r.dataKey)})` }} />
            {PROVIDER_LABEL[r.dataKey as Provider]}
          </span>
          <span className="v">{money(Number(r.value))}</span>
        </div>
      ))}
      <div className="tt-row tt-total">
        <span className="k">Total</span>
        <span className="v">{money(point.total)}</span>
      </div>
    </div>
  );
}

export function DailyCostChart({ data, providers }: { data: DayPoint[]; providers: Provider[] }) {
  return (
    <div className="chart" style={{ height: 300 }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} strokeWidth={1} />
          <XAxis dataKey="day" tickFormatter={shortDate} minTickGap={28} tickLine={false} />
          <YAxis tickFormatter={(v) => money(v, { compact: true })} width={56} axisLine={false} tickLine={false} />
          <Tooltip content={<DailyTooltip />} cursor={{ strokeWidth: 1 }} isAnimationActive={false} />
          {providers.map((p) => (
            <Area
              key={p}
              type="monotone"
              dataKey={p}
              stackId="1"
              stroke={`var(--${p})`}
              strokeWidth={2}
              fill={`var(--${p})`}
              fillOpacity={0.28}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
