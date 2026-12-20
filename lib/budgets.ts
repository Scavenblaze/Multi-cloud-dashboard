import { randomUUID } from "node:crypto";
import { collections } from "./mongodb";
import { addDays, daysInMonth, monthKey, startOfMonth } from "./dates";
import { getBounds } from "./queries";
import { getSettings } from "./settings";

export { parseEmails } from "./settings";
import { PROVIDER_LABEL, type BudgetDoc, type Provider } from "./types";

export type BudgetStatus = "ok" | "at-risk" | "over";

export interface BudgetEvaluation {
  budget: BudgetDoc;
  scopeLabel: string;
  mtd: number;
  forecast: number;
  pctUsed: number;
  pctForecast: number;
  crossed: number[];
  status: BudgetStatus;
  month: string;
}

export function scopeLabel(b: Pick<BudgetDoc, "scopeType" | "scopeValue">) {
  if (b.scopeType === "total") return "All clouds";
  if (b.scopeType === "provider") return PROVIDER_LABEL[b.scopeValue as Provider] ?? b.scopeValue ?? "";
  return `Team: ${b.scopeValue}`;
}

/**
 * Evaluate every budget for the anchor month: month-to-date spend, a forecast (MTD + last-7-day run
 * rate × days left), crossed thresholds and an ok/at-risk/over status. One grouped pipeline over
 * provider×team feeds all budgets regardless of scope.
 */
export async function evaluateBudgets(): Promise<{ evaluations: BudgetEvaluation[]; anchor: Date | null }> {
  const { budgets, costs } = await collections();
  const list = await budgets.find().sort({ createdAt: 1 }).toArray();
  const [bounds, settings] = await Promise.all([getBounds(), getSettings()]);
  const thresholds = [settings.budgetWarnAt, 1];
  if (!bounds || !list.length) return { evaluations: [], anchor: bounds?.max ?? null };

  const anchor = bounds.max;
  const monthStart = startOfMonth(anchor);
  const last7From = addDays(anchor, -6);
  const groups = await costs
    .aggregate<{ _id: { provider: Provider; team: string }; mtd: number; last7: number }>([
      { $match: { date: { $gte: monthStart < last7From ? monthStart : last7From, $lte: anchor } } },
      {
        $group: {
          _id: { provider: "$provider", team: "$team" },
          mtd: { $sum: { $cond: [{ $gte: ["$date", monthStart] }, "$cost", 0] } },
          last7: { $sum: { $cond: [{ $gte: ["$date", last7From] }, "$cost", 0] } },
        },
      },
    ])
    .toArray();

  const remaining = daysInMonth(anchor) - anchor.getUTCDate();
  const evaluations = list.map<BudgetEvaluation>((b) => {
    const rows = groups.filter(
      (g) =>
        b.scopeType === "total" ||
        (b.scopeType === "provider" && g._id.provider === b.scopeValue) ||
        (b.scopeType === "team" && g._id.team === b.scopeValue),
    );
    const mtd = rows.reduce((a, r) => a + r.mtd, 0);
    const last7 = rows.reduce((a, r) => a + r.last7, 0);
    const forecast = mtd + (last7 / 7) * remaining;
    const crossed = thresholds.filter((t) => mtd >= t * b.monthlyLimit);
    const status: BudgetStatus =
      mtd >= b.monthlyLimit ? "over" : forecast >= b.monthlyLimit || crossed.length ? "at-risk" : "ok";
    return {
      budget: b,
      scopeLabel: scopeLabel(b),
      mtd,
      forecast,
      pctUsed: mtd / b.monthlyLimit,
      pctForecast: forecast / b.monthlyLimit,
      crossed,
      status,
      month: monthKey(anchor),
    };
  });
  return { evaluations, anchor };
}

export async function createBudget(input: Omit<BudgetDoc, "_id" | "createdAt"> & { _id?: string }) {
  const { budgets } = await collections();
  const doc: BudgetDoc = { ...input, _id: input._id ?? randomUUID(), createdAt: new Date() };
  await budgets.replaceOne({ _id: doc._id }, doc, { upsert: true });
  return doc;
}

export async function deleteBudget(id: string) {
  const { budgets } = await collections();
  await budgets.deleteOne({ _id: id });
}
