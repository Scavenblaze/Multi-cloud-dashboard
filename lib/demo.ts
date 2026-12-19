import { collections } from "./mongodb";
import { importCsv } from "./ingest";
import { generateSampleData } from "./sample";
import { createBudget } from "./budgets";
import { addDays, daysInMonth } from "./dates";
import { getBounds } from "./queries";
import { getSettings } from "./settings";
import type { ImportDoc, Provider } from "./types";

export async function loadSampleData(): Promise<ImportDoc[]> {
  const c = await collections();
  await Promise.all([c.costs.deleteMany({}), c.resources.deleteMany({}), c.imports.deleteMany({}), c.alerts.deleteMany({})]);
  const data = generateSampleData();
  const results: ImportDoc[] = [];
  results.push(await importCsv(data.aws, "sample/aws-cur.csv", "aws"));
  results.push(await importCsv(data.gcp, "sample/gcp-billing-export.csv", "gcp"));
  results.push(await importCsv(data.azure, "sample/azure-cost-export.csv", "azure"));
  results.push(await importCsv(data.inventory, "sample/resource-inventory.csv", "inventory"));
  await seedSampleBudgets();
  return results;
}

// Sized against the sample's run rate so some budgets are healthy and some at risk.
async function seedSampleBudgets() {
  const bounds = await getBounds();
  if (!bounds) return;
  const { costs, budgets } = await collections();
  await budgets.deleteMany({ _id: { $regex: /^sample-/ } });
  const since = addDays(bounds.max, -29);
  const rows = await costs
    .aggregate<{ _id: { provider: Provider; team: string }; cost: number }>([
      { $match: { date: { $gte: since } } },
      { $group: { _id: { provider: "$provider", team: "$team" }, cost: { $sum: "$cost" } } },
    ])
    .toArray();
  const runRate = (pred: (r: (typeof rows)[number]) => boolean) =>
    (rows.filter(pred).reduce((a, r) => a + r.cost, 0) / 30) * daysInMonth(bounds.max);
  const round = (n: number) => Math.max(10000, Math.round(n / 10000) * 10000);
  const settings = await getSettings();
  const specs = [
    { _id: "sample-total", name: "Company cloud spend", scopeType: "total" as const, scopeValue: null, monthlyLimit: round(runRate(() => true) * 1.15) },
    { _id: "sample-aws", name: "AWS", scopeType: "provider" as const, scopeValue: "aws", monthlyLimit: round(runRate((r) => r._id.provider === "aws") * 1.08) },
    { _id: "sample-gcp", name: "Google Cloud", scopeType: "provider" as const, scopeValue: "gcp", monthlyLimit: round(runRate((r) => r._id.provider === "gcp") * 0.85) },
    { _id: "sample-azure", name: "Azure", scopeType: "provider" as const, scopeValue: "azure", monthlyLimit: round(runRate((r) => r._id.provider === "azure") * 1.25) },
    { _id: "sample-data-eng", name: "Data engineering", scopeType: "team" as const, scopeValue: "data-eng", monthlyLimit: round(runRate((r) => r._id.team === "data-eng") * 0.9) },
  ];
  for (const s of specs) await createBudget({ ...s, thresholds: [settings.budgetWarnAt, 1], emails: [] });
}

export async function clearAllData() {
  const c = await collections();
  await Promise.all([
    c.costs.deleteMany({}),
    c.resources.deleteMany({}),
    c.imports.deleteMany({}),
    c.alerts.deleteMany({}),
    c.budgets.deleteMany({}),
  ]);
}
