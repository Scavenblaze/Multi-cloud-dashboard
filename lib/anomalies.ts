import type { Document } from "mongodb";
import { collections } from "./mongodb";
import { addDays, ymd } from "./dates";
import { getBounds } from "./queries";
import { getSettings } from "./settings";

const MIN_WINDOW_DAYS = 5;

export type SpikeScope = "total" | "provider" | "team" | "service";
export const SCOPE_LABEL: Record<SpikeScope, string> = {
  total: "All clouds",
  provider: "Provider",
  team: "Team",
  service: "Service",
};

const SCOPE_KEY: Record<SpikeScope, unknown> = {
  total: { $literal: "all" },
  provider: "$provider",
  team: "$team",
  service: { $concat: ["$provider", " · ", "$service"] },
};

export interface Spike {
  scope: SpikeScope;
  key: string;
  day: Date;
  cost: number;
  avg7: number;
  pctAbove: number;
  delta: number;
}

export interface SeriesPoint {
  day: string;
  cost: number;
  avg7: number | null;
  threshold: number | null;
  spike: boolean;
}

// The baseline is the 7 calendar days before each day, so a spike never inflates its own average.
function dailyWithBaseline(scope: SpikeScope): Document[] {
  return [
    { $group: { _id: { key: SCOPE_KEY[scope], day: "$date" }, cost: { $sum: "$cost" } } },
    { $project: { _id: 0, key: "$_id.key", day: "$_id.day", cost: 1 } },
    {
      $setWindowFields: {
        partitionBy: "$key",
        sortBy: { day: 1 },
        output: {
          avg7: { $avg: "$cost", window: { range: [-7, -1], unit: "day" } },
          n7: { $sum: 1, window: { range: [-7, -1], unit: "day" } },
        },
      },
    },
    {
      $addFields: {
        delta: { $subtract: ["$cost", { $ifNull: ["$avg7", 0] }] },
        pctAbove: {
          $cond: [{ $gt: ["$avg7", 0] }, { $subtract: [{ $divide: ["$cost", "$avg7"] }, 1] }, null],
        },
      },
    },
  ];
}

function spikeMatch(spikeThreshold: number, spikeMinDelta: number): Document {
  return {
    $match: {
      n7: { $gte: MIN_WINDOW_DAYS },
      pctAbove: { $gt: spikeThreshold },
      delta: { $gte: spikeMinDelta },
    },
  };
}

export async function detectSpikes(opts: { from: Date; to: Date; scopes?: SpikeScope[] }): Promise<Spike[]> {
  const scopes = opts.scopes ?? (["total", "provider", "team", "service"] as SpikeScope[]);
  const [{ costs }, { spikeThreshold, spikeMinDelta }] = await Promise.all([collections(), getSettings()]);
  const facet: Record<string, Document[]> = {};
  for (const s of scopes) {
    facet[s] = [
      ...dailyWithBaseline(s),
      { $match: { day: { $gte: opts.from, $lte: opts.to } } },
      spikeMatch(spikeThreshold, spikeMinDelta),
      { $project: { n7: 0 } },
    ];
  }
  const [res] = await costs
    .aggregate<Record<SpikeScope, Omit<Spike, "scope">[]>>([
      { $match: { date: { $gte: addDays(opts.from, -7), $lte: opts.to } } },
      { $facet: facet },
    ])
    .toArray();
  return scopes
    .flatMap((s) => (res?.[s] ?? []).map((x) => ({ ...x, scope: s })))
    .sort((a, b) => b.day.getTime() - a.day.getTime() || b.delta - a.delta);
}

export async function getSpikeDrivers(days: Date[], top = 3) {
  if (!days.length) return new Map<string, { key: string; delta: number; cost: number }[]>();
  const { costs } = await collections();
  const times = days.map((d) => d.getTime());
  const min = new Date(Math.min(...times));
  const max = new Date(Math.max(...times));
  const rows = await costs
    .aggregate<{ _id: Date; drivers: { key: string; delta: number; cost: number }[] }>([
      { $match: { date: { $gte: addDays(min, -7), $lte: max } } },
      ...dailyWithBaseline("service"),
      { $match: { day: { $in: days }, delta: { $gt: 0 } } },
      { $sort: { delta: -1 } },
      { $group: { _id: "$day", drivers: { $push: { key: "$key", delta: "$delta", cost: "$cost" } } } },
      { $project: { drivers: { $slice: ["$drivers", top] } } },
    ])
    .toArray();
  return new Map(rows.map((r) => [ymd(r._id), r.drivers]));
}

export async function getScopeSeries(scope: SpikeScope, key: string, days: number): Promise<SeriesPoint[]> {
  const [bounds, { spikeThreshold, spikeMinDelta }] = await Promise.all([getBounds(), getSettings()]);
  if (!bounds) return [];
  const { costs } = await collections();
  const to = bounds.max;
  const from = addDays(to, -(days - 1));
  const rows = await costs
    .aggregate<{ day: Date; cost: number; avg7: number | null; n7: number; pctAbove: number | null; delta: number }>([
      { $match: { date: { $gte: addDays(from, -7), $lte: to } } },
      ...dailyWithBaseline(scope),
      { $match: { key: scope === "total" ? "all" : key, day: { $gte: from } } },
      { $sort: { day: 1 } },
    ])
    .toArray();
  const byDay = new Map(rows.map((r) => [ymd(r.day), r]));
  const out: SeriesPoint[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const r = byDay.get(ymd(d));
    const ok = r && r.n7 >= MIN_WINDOW_DAYS && r.avg7 != null;
    out.push({
      day: ymd(d),
      cost: r?.cost ?? 0,
      avg7: ok ? r!.avg7 : null,
      threshold: ok ? r!.avg7! * (1 + spikeThreshold) : null,
      spike: Boolean(ok && r!.pctAbove! > spikeThreshold && r!.delta >= spikeMinDelta),
    });
  }
  return out;
}

export async function getScopeKeys(scope: SpikeScope): Promise<string[]> {
  if (scope === "total") return ["all"];
  const { costs } = await collections();
  const rows = await costs
    .aggregate<{ _id: string; cost: number }>([
      { $group: { _id: SCOPE_KEY[scope], cost: { $sum: "$cost" } } },
      { $sort: { cost: -1 } },
    ])
    .toArray();
  return rows.map((r) => r._id);
}
