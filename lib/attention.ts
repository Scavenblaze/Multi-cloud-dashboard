import { collections } from "./mongodb";
import { addDays } from "./dates";
import { detectSpikes } from "./anomalies";
import { evaluateBudgets } from "./budgets";
import { getRecommendations } from "./recommendations";
import { emailConfigured } from "./email";
import { getBounds } from "./queries";
import { getSettings } from "./settings";

/**
 * The Overview "needs attention" summary: recent spikes, non-ok budgets, savings recommendations and
 * the untagged-spend share, computed in parallel. Returns null when there's no data. Also feeds the
 * nav badge counts, so it's computed once per request.
 */
export async function getAttention() {
  const bounds = await getBounds();
  if (!bounds) return null;
  const { costs } = await collections();
  const since = addDays(bounds.max, -29);
  const [spikes, { evaluations }, recs, [tagRow], settings] = await Promise.all([
    detectSpikes({ from: addDays(bounds.max, -6), to: bounds.max, scopes: ["total", "provider", "team"] }),
    evaluateBudgets(),
    getRecommendations(),
    costs
      .aggregate<{ total: number; untagged: number }>([
        { $match: { date: { $gte: since } } },
        {
          $group: {
            _id: null,
            total: { $sum: "$cost" },
            untagged: { $sum: { $cond: [{ $eq: ["$team", "untagged"] }, "$cost", 0] } },
          },
        },
      ])
      .toArray(),
    getSettings(),
  ]);
  return {
    dataThrough: bounds.max,
    spikes,
    budgets: evaluations.filter((e) => e.status !== "ok"),
    recs: recs.items,
    savings: recs.items.reduce((a, r) => a + r.monthlySavings, 0),
    untaggedShare: tagRow?.total ? tagRow.untagged / tagRow.total : 0,
    untagged: tagRow?.untagged ?? 0,
    emailOn: emailConfigured() && settings.alertsEnabled,
  };
}
