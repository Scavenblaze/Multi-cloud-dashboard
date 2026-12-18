import { collections } from "./mongodb";
import { addDays } from "./dates";
import { getBounds } from "./queries";
import type { Provider } from "./types";

export const RULES = {
  idleAvgCpu: Number(process.env.IDLE_AVG_CPU ?? 5),
  idleMaxCpu: Number(process.env.IDLE_MAX_CPU ?? 15),
  oversizedAvgCpu: Number(process.env.OVERSIZED_AVG_CPU ?? 20),
  oversizedMaxCpu: Number(process.env.OVERSIZED_MAX_CPU ?? 50),
  oversizedMinVcpus: 4,
};

export type RecType = "idle-vm" | "unattached-disk" | "oversized";
export const REC_LABEL: Record<RecType, string> = {
  "idle-vm": "Idle VM",
  "unattached-disk": "Unattached disk",
  oversized: "Oversized instance",
};

export interface Recommendation {
  _id: string;
  provider: Provider;
  resourceId: string;
  name: string;
  team: string;
  region: string;
  size: string;
  vcpus: number | null;
  memoryGb: number | null;
  avgCpuPct: number | null;
  maxCpuPct: number | null;
  avgMemPct: number | null;
  type: RecType;
  action: string;
  targetSize: string | null;
  monthlyCost: number;
  monthlySavings: number;
  billedDays: number;
}

const AWS_LADDER = ["nano", "micro", "small", "medium", "large", "xlarge", "2xlarge", "4xlarge", "8xlarge", "12xlarge", "16xlarge", "24xlarge"];

export function downsize(provider: Provider, size: string): string | null {
  if (provider === "aws") {
    const [family, tier] = size.split(".");
    const i = AWS_LADDER.indexOf(tier);
    if (i <= 0) return null;
    // 12xlarge/24xlarge step down to 8xlarge/16xlarge (no 6xlarge in most families)
    const down = tier === "12xlarge" ? "8xlarge" : tier === "24xlarge" ? "12xlarge" : AWS_LADDER[i - 1];
    return `${family}.${down}`;
  }
  if (provider === "gcp") {
    const g = /^(.*-)(\d+)$/.exec(size);
    return g && +g[2] > 2 ? `${g[1]}${+g[2] / 2}` : null;
  }
  const a = /^(Standard_[A-Z]+)(\d+)(.*)$/.exec(size);
  return a && +a[2] > 2 ? `${a[1]}${+a[2] / 2}${a[3]}` : null;
}

// Savings come from each resource's billed run rate over the last 30 days, not list prices.
export async function getRecommendations(): Promise<{ items: Recommendation[]; inventoryCount: number }> {
  const bounds = await getBounds();
  const { resources } = await collections();
  const inventoryCount = await resources.countDocuments();
  if (!inventoryCount) return { items: [], inventoryCount };
  const since = bounds ? addDays(bounds.max, -29) : new Date(0);
  const isNum = (f: string) => ({ $isNumber: f });

  const rows = await resources
    .aggregate<Omit<Recommendation, "targetSize">>([
      {
        $lookup: {
          from: "cost_records",
          localField: "resourceId",
          foreignField: "resourceId",
          pipeline: [
            { $match: { date: { $gte: since } } },
            { $group: { _id: null, cost: { $sum: "$cost" }, days: { $addToSet: "$date" } } },
          ],
          as: "billing",
        },
      },
      {
        $addFields: {
          cost30: { $ifNull: [{ $first: "$billing.cost" }, 0] },
          billedDays: { $size: { $ifNull: [{ $first: "$billing.days" }, []] } },
        },
      },
      {
        $addFields: {
          monthlyCost: {
            $cond: [{ $gt: ["$billedDays", 0] }, { $multiply: [{ $divide: ["$cost30", "$billedDays"] }, 30.4] }, 0],
          },
          rec: {
            $switch: {
              branches: [
                {
                  case: { $and: [{ $eq: ["$resourceType", "disk"] }, { $eq: ["$state", "unattached"] }] },
                  then: { type: "unattached-disk", action: "Snapshot, then delete the unattached disk", savingsPct: 1 },
                },
                {
                  case: {
                    $and: [
                      { $eq: ["$resourceType", "vm"] },
                      { $eq: ["$state", "running"] },
                      isNum("$avgCpuPct"),
                      isNum("$maxCpuPct"),
                      { $lt: ["$avgCpuPct", RULES.idleAvgCpu] },
                      { $lt: ["$maxCpuPct", RULES.idleMaxCpu] },
                    ],
                  },
                  then: { type: "idle-vm", action: "Stop or terminate the idle VM", savingsPct: 1 },
                },
                {
                  case: {
                    $and: [
                      { $eq: ["$resourceType", "vm"] },
                      { $eq: ["$state", "running"] },
                      isNum("$avgCpuPct"),
                      isNum("$maxCpuPct"),
                      { $lt: ["$avgCpuPct", RULES.oversizedAvgCpu] },
                      { $lt: ["$maxCpuPct", RULES.oversizedMaxCpu] },
                      { $gte: [{ $ifNull: ["$vcpus", 0] }, RULES.oversizedMinVcpus] },
                    ],
                  },
                  then: { type: "oversized", action: "Downsize one instance size", savingsPct: 0.5 },
                },
              ],
              default: null,
            },
          },
        },
      },
      { $match: { rec: { $ne: null } } },
      {
        $project: {
          provider: 1, resourceId: 1, name: 1, team: 1, region: 1, size: 1, vcpus: 1, memoryGb: 1,
          avgCpuPct: 1, maxCpuPct: 1, avgMemPct: 1, billedDays: 1, monthlyCost: 1,
          type: "$rec.type",
          action: "$rec.action",
          monthlySavings: { $multiply: ["$monthlyCost", "$rec.savingsPct"] },
        },
      },
      { $sort: { monthlySavings: -1 } },
    ])
    .toArray();

  return {
    inventoryCount,
    items: rows.map((r) => {
      const targetSize = r.type === "oversized" ? downsize(r.provider, r.size) : null;
      return { ...r, targetSize, action: targetSize ? `Downsize ${r.size} → ${targetSize}` : r.action };
    }),
  };
}
