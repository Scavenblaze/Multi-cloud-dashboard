import type { Category } from "../types";
import { categorize, envFromTags, getter, num, parseCsv, parseTagBlob, teamFromTags, utcDay, type ParseResult } from "./common";

const METER_MAP: Record<string, [string, Category]> = {
  "Virtual Machines": ["Virtual Machines", "compute"],
  Storage: ["Storage", "storage"],
  "SQL Database": ["SQL Database", "database"],
  "Azure Cosmos DB": ["Cosmos DB", "database"],
  Bandwidth: ["Bandwidth", "network"],
  "Virtual Network": ["Virtual Network", "network"],
  "Load Balancer": ["Load Balancer", "network"],
  Functions: ["Functions", "serverless"],
  "Azure App Service": ["App Service", "compute"],
  "Log Analytics": ["Log Analytics", "monitoring"],
  "Azure Monitor": ["Azure Monitor", "monitoring"],
  "Azure Kubernetes Service": ["AKS", "containers"],
  "Azure Synapse Analytics": ["Synapse", "analytics"],
};

export function parseAzure(text: string): ParseResult {
  const { rows, headers } = parseCsv(text);
  const get = getter(headers);
  let skipped = 0;
  const warnings: string[] = [];
  const records: ParseResult["records"] = [];

  for (const row of rows) {
    const date = utcDay(get(row, "Date", "UsageDate", "date", "usageDate"));
    const costStr = get(row, "CostInBillingCurrency", "costInBillingCurrency", "PreTaxCost", "Cost", "CostInUsd");
    if (!date || costStr === "") {
      skipped++;
      continue;
    }
    const meterCategory = get(row, "MeterCategory", "meterCategory");
    const meterSub = get(row, "MeterSubCategory", "meterSubCategory");
    const meterName = get(row, "MeterName", "meterName");
    let [service, category] = METER_MAP[meterCategory] ?? [meterCategory || "Other", categorize(meterCategory, meterSub)];
    if (meterCategory === "Storage" && /Managed Disks/i.test(meterSub)) [service, category] = ["Managed Disks", "storage"];

    const tags = parseTagBlob(get(row, "Tags", "tags"));
    const cost = num(costStr);
    const resourceId = get(row, "ResourceId", "InstanceId", "resourceId", "InstanceName");
    records.push({
      provider: "azure",
      date,
      accountId: get(row, "SubscriptionId", "SubscriptionGuid", "subscriptionId") || "unknown",
      accountName: get(row, "SubscriptionName", "subscriptionName") || null,
      service,
      serviceRaw: meterCategory,
      category,
      sku: [meterSub, meterName].filter(Boolean).join(" / "),
      resourceId: resourceId ? resourceId.toLowerCase() : null,
      region: get(row, "ResourceLocation", "resourceLocation", "Location") || "global",
      team: teamFromTags(tags),
      env: envFromTags(tags),
      tags,
      usageAmount: num(get(row, "Quantity", "quantity", "UsageQuantity")),
      usageUnit: get(row, "UnitOfMeasure", "unitOfMeasure"),
      listCost: cost,
      cost,
      currency: get(row, "BillingCurrency", "billingCurrency", "BillingCurrencyCode", "Currency") || "USD",
    });
  }
  if (skipped) warnings.push(`${skipped} Azure rows had no date or cost and were skipped.`);
  return { records, warnings, skipped };
}
