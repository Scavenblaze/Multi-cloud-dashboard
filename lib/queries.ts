import { collections } from "./mongodb";
import { addDays, daysInMonth, startOfMonth, ymd } from "./dates";
import { PROVIDERS, type Provider } from "./types";

export interface Filters {
  days: number;
  provider: Provider | null;
}

export const RANGE_OPTIONS = [7, 30, 60, 90] as const;

export function parseFilters(sp: Record<string, string | string[] | undefined>, defaultDays = 30): Filters {
  const days = Number(sp.days);
  const provider = typeof sp.provider === "string" && (PROVIDERS as string[]).includes(sp.provider) ? (sp.provider as Provider) : null;
  return { days: (RANGE_OPTIONS as readonly number[]).includes(days) ? days : defaultDays, provider };
}

// Ranges anchor to the latest billed day rather than today, because exports lag.
/** Earliest and latest billed day in the data (null if empty). Every range anchors to `max`, not today. */
export async function getBounds(): Promise<{ min: Date; max: Date } | null> {
  const { costs } = await collections();
  const [row] = await costs
    .aggregate<{ min: Date; max: Date }>([{ $group: { _id: null, min: { $min: "$date" }, max: { $max: "$date" } } }])
    .toArray();
  return row ? { min: row.min, max: row.max } : null;
}

export interface DayPoint {
  day: string;
  total: number;
  aws: number;
  gcp: number;
  azure: number;
}
export interface ServiceRow {
  provider: Provider;
  service: string;
  category: string;
  cost: number;
}
export interface TeamRow {
  team: string;
  total: number;
  aws: number;
  gcp: number;
  azure: number;
  previous: number | null;
}

/**
 * Everything the Overview page needs in one `$facet` round-trip: total (+untagged), previous-period
 * total, and by-provider / by-day / by-service / by-team / by-category breakdowns. Days are filled to
 * a continuous series, and the previous period is returned only when history fully covers it.
 */
export async function getOverview(f: Filters) {
  const bounds = await getBounds();
  if (!bounds) return null;
  const { costs } = await collections();
  const to = bounds.max;
  const from = addDays(to, -(f.days - 1));
  const prevFrom = addDays(from, -f.days);
  const providerMatch = f.provider ? { provider: f.provider } : {};

  const [facets] = await costs
    .aggregate<{
      total: { cost: number; untagged: number }[];
      previous: { cost: number }[];
      byProvider: { _id: Provider; cost: number }[];
      byDay: { day: Date; total: number; providers: Partial<Record<Provider, number>> }[];
      byService: { _id: { provider: Provider; service: string }; cost: number; category: string }[];
      byTeam: { team: string; total: number; providers: Partial<Record<Provider, number>> }[];
      byCategory: { _id: string; cost: number }[];
      prevByTeam: { _id: string; cost: number }[];
    }>([
      { $match: { date: { $gte: prevFrom, $lte: to }, ...providerMatch } },
      {
        $facet: {
          total: [
            { $match: { date: { $gte: from } } },
            {
              $group: {
                _id: null,
                cost: { $sum: "$cost" },
                untagged: { $sum: { $cond: [{ $eq: ["$team", "untagged"] }, "$cost", 0] } },
              },
            },
          ],
          previous: [{ $match: { date: { $lt: from } } }, { $group: { _id: null, cost: { $sum: "$cost" } } }],
          byProvider: [
            { $match: { date: { $gte: from } } },
            { $group: { _id: "$provider", cost: { $sum: "$cost" } } },
            { $sort: { cost: -1 } },
          ],
          byDay: [
            { $match: { date: { $gte: from } } },
            { $group: { _id: { day: "$date", provider: "$provider" }, cost: { $sum: "$cost" } } },
            {
              $group: {
                _id: "$_id.day",
                total: { $sum: "$cost" },
                providers: { $push: { k: "$_id.provider", v: "$cost" } },
              },
            },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, day: "$_id", total: 1, providers: { $arrayToObject: "$providers" } } },
          ],
          byService: [
            { $match: { date: { $gte: from } } },
            {
              $group: {
                _id: { provider: "$provider", service: "$service" },
                cost: { $sum: "$cost" },
                category: { $first: "$category" },
              },
            },
            { $sort: { cost: -1 } },
            { $limit: 12 },
          ],
          byTeam: [
            { $match: { date: { $gte: from } } },
            { $group: { _id: { team: "$team", provider: "$provider" }, cost: { $sum: "$cost" } } },
            {
              $group: {
                _id: "$_id.team",
                total: { $sum: "$cost" },
                providers: { $push: { k: "$_id.provider", v: "$cost" } },
              },
            },
            { $sort: { total: -1 } },
            { $project: { _id: 0, team: "$_id", total: 1, providers: { $arrayToObject: "$providers" } } },
          ],
          prevByTeam: [{ $match: { date: { $lt: from } } }, { $group: { _id: "$team", cost: { $sum: "$cost" } } }],
          byCategory: [
            { $match: { date: { $gte: from } } },
            { $group: { _id: "$category", cost: { $sum: "$cost" } } },
            { $sort: { cost: -1 } },
          ],
        },
      },
    ])
    .toArray();

  const byDayMap = new Map(facets.byDay.map((d) => [ymd(d.day), d]));
  const daily: DayPoint[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const row = byDayMap.get(ymd(d));
    daily.push({
      day: ymd(d),
      total: row?.total ?? 0,
      aws: row?.providers.aws ?? 0,
      gcp: row?.providers.gcp ?? 0,
      azure: row?.providers.azure ?? 0,
    });
  }

  const total = facets.total[0]?.cost ?? 0;
  const previousComplete = bounds.min <= prevFrom;
  const prevTeam = new Map(facets.prevByTeam.map((t) => [t._id, t.cost]));
  return {
    from,
    to,
    bounds,
    total,
    untagged: facets.total[0]?.untagged ?? 0,
    previous: previousComplete ? (facets.previous[0]?.cost ?? 0) : null,
    byProvider: PROVIDERS.map((p) => ({ provider: p, cost: facets.byProvider.find((x) => x._id === p)?.cost ?? 0 })),
    daily,
    byService: facets.byService.map<ServiceRow>((s) => ({ ...s._id, cost: s.cost, category: s.category })),
    byTeam: facets.byTeam.map<TeamRow>((t) => ({
      team: t.team,
      total: t.total,
      aws: t.providers.aws ?? 0,
      gcp: t.providers.gcp ?? 0,
      azure: t.providers.azure ?? 0,
      previous: previousComplete ? (prevTeam.get(t.team) ?? 0) : null,
    })),
    byCategory: facets.byCategory.map((c) => ({ category: c._id, cost: c.cost })),
  };
}

export async function getMonthToDate(provider: Provider | null = null) {
  const bounds = await getBounds();
  if (!bounds) return null;
  const { costs } = await collections();
  const anchor = bounds.max;
  const monthStart = startOfMonth(anchor);
  const last7From = addDays(anchor, -6);
  const [row] = await costs
    .aggregate<{ mtd: number; last7: number }>([
      {
        $match: {
          date: { $gte: monthStart < last7From ? monthStart : last7From, $lte: anchor },
          ...(provider ? { provider } : {}),
        },
      },
      {
        $group: {
          _id: null,
          mtd: { $sum: { $cond: [{ $gte: ["$date", monthStart] }, "$cost", 0] } },
          last7: { $sum: { $cond: [{ $gte: ["$date", last7From] }, "$cost", 0] } },
        },
      },
    ])
    .toArray();
  const elapsed = anchor.getUTCDate();
  const dim = daysInMonth(anchor);
  const mtd = row?.mtd ?? 0;
  const forecast = mtd + ((row?.last7 ?? 0) / 7) * (dim - elapsed);
  return { anchor, monthStart, mtd, forecast, elapsed, daysInMonth: dim };
}

export const DIMENSIONS = {
  provider: { label: "Provider", field: "$provider" },
  service: { label: "Service", field: { $concat: ["$provider", " · ", "$service"] } },
  team: { label: "Team tag", field: "$team" },
  category: { label: "Category", field: "$category" },
  account: { label: "Account / project", field: { $concat: ["$provider", " · ", { $ifNull: ["$accountName", "$accountId"] }] } },
  region: { label: "Region", field: { $concat: ["$provider", " · ", "$region"] } },
} as const;
export type Dimension = keyof typeof DIMENSIONS;

/**
 * Cost grouped by any {@link Dimension}, each row with its share, daily average, week-over-week
 * change and a filled daily sparkline. One pipeline serves the whole Explore page.
 */
export async function getBreakdown(dimension: Dimension, f: Filters) {
  const bounds = await getBounds();
  if (!bounds) return null;
  const { costs } = await collections();
  const to = bounds.max;
  const from = addDays(to, -(f.days - 1));
  const last7 = addDays(to, -6);
  const prior7 = addDays(to, -13);
  const rows = await costs
    .aggregate<{ key: string; cost: number; last7: number; prior7: number; daily: { day: Date; cost: number }[] }>([
      { $match: { date: { $gte: from < prior7 ? from : prior7, $lte: to }, ...(f.provider ? { provider: f.provider } : {}) } },
      {
        $group: {
          _id: { key: DIMENSIONS[dimension].field, day: "$date" },
          cost: { $sum: "$cost" },
        },
      },
      {
        $group: {
          _id: "$_id.key",
          cost: { $sum: { $cond: [{ $gte: ["$_id.day", from] }, "$cost", 0] } },
          last7: { $sum: { $cond: [{ $gte: ["$_id.day", last7] }, "$cost", 0] } },
          prior7: { $sum: { $cond: [{ $and: [{ $gte: ["$_id.day", prior7] }, { $lt: ["$_id.day", last7] }] }, "$cost", 0] } },
          daily: { $push: { day: "$_id.day", cost: "$cost" } },
        },
      },
      { $match: { cost: { $gt: 0 } } },
      { $sort: { cost: -1 } },
      { $project: { _id: 0, key: "$_id", cost: 1, last7: 1, prior7: 1, daily: 1 } },
    ])
    .toArray();
  const total = rows.reduce((a, r) => a + r.cost, 0);
  return {
    from,
    to,
    total,
    rows: rows.map((r) => ({
      key: r.key,
      cost: r.cost,
      share: total ? r.cost / total : 0,
      dailyAvg: r.cost / f.days,
      wow: r.prior7 > 0 ? r.last7 / r.prior7 - 1 : null,
      spark: buildSpark(r.daily, from, to),
    })),
  };
}

function buildSpark(daily: { day: Date; cost: number }[], from: Date, to: Date) {
  const m = new Map(daily.map((d) => [ymd(d.day), d.cost]));
  const out: number[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(m.get(ymd(d)) ?? 0);
  return out;
}

export async function getRecentImports(limit = 10) {
  const { imports } = await collections();
  return imports.find().sort({ createdAt: -1 }).limit(limit).toArray();
}
