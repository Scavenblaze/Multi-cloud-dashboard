import type { Category } from "../types";
import { categorize, envFromTags, getter, num, parseCsv, parseTagBlob, teamFromTags, utcDay, type ParseResult } from "./common";

const SERVICE_MAP: Record<string, [string, Category]> = {
  "Compute Engine": ["Compute Engine", "compute"],
  "Cloud Storage": ["Cloud Storage", "storage"],
  BigQuery: ["BigQuery", "analytics"],
  "Cloud SQL": ["Cloud SQL", "database"],
  "Kubernetes Engine": ["GKE", "containers"],
  "Cloud Run": ["Cloud Run", "serverless"],
  "Cloud Functions": ["Cloud Functions", "serverless"],
  Networking: ["Networking", "network"],
  "Cloud Logging": ["Cloud Logging", "monitoring"],
  "Cloud Monitoring": ["Cloud Monitoring", "monitoring"],
  "Cloud Spanner": ["Spanner", "database"],
  "Cloud Pub/Sub": ["Pub/Sub", "analytics"],
};

function creditsTotal(raw: string): number {
  if (!raw) return 0;
  const s = raw.trim();
  if (s.startsWith("[")) {
    try {
      return (JSON.parse(s) as { amount?: number }[]).reduce((a, c) => a + Number(c.amount ?? 0), 0);
    } catch {
      return 0;
    }
  }
  return num(s);
}

export function parseGcp(text: string): ParseResult {
  const { rows, headers } = parseCsv(text);
  const get = getter(headers);
  let skipped = 0;
  const warnings: string[] = [];
  const records: ParseResult["records"] = [];

  for (const row of rows) {
    const date = utcDay(get(row, "usage_start_time", "Usage start date", "usage_start_date"));
    const costStr = get(row, "cost", "Cost ($)", "Cost");
    if (!date || costStr === "") {
      skipped++;
      continue;
    }
    const serviceRaw = get(row, "service.description", "service_description", "Service description");
    const sku = get(row, "sku.description", "sku_description", "SKU description");
    let [service, category] = SERVICE_MAP[serviceRaw] ?? [serviceRaw || "Other", categorize(serviceRaw, sku)];
    if (serviceRaw === "Compute Engine") {
      if (/PD Capacity|Storage PD|PD Snapshot|SSD backed PD|Hyperdisk/i.test(sku)) [service, category] = ["Persistent Disk", "storage"];
      else if (/Egress|Network|Load Balanc/i.test(sku)) [service, category] = ["Networking", "network"];
    }

    const tags = parseTagBlob(get(row, "labels", "Labels"));
    for (const h of headers) {
      const m = /^labels?[._](.+)$/i.exec(h);
      if (m && row[h]) tags[m[1]] = row[h];
    }
    const listCost = num(costStr);
    const cost = listCost + creditsTotal(get(row, "credits", "credits_amount", "Credits"));
    const resourceName = get(row, "resource.global_name", "resource.name", "resource_name", "Resource name");

    records.push({
      provider: "gcp",
      date,
      accountId: get(row, "project.id", "project_id", "Project ID") || "no-project",
      accountName: get(row, "project.name", "project_name", "Project name") || null,
      service,
      serviceRaw,
      category,
      sku,
      resourceId: resourceName ? resourceName.toLowerCase() : null,
      region: get(row, "location.region", "location_region", "location.location", "Location") || "global",
      team: teamFromTags(tags),
      env: envFromTags(tags),
      tags,
      usageAmount: num(get(row, "usage.amount_in_pricing_units", "usage.amount", "usage_amount", "Usage amount")),
      usageUnit: get(row, "usage.pricing_unit", "usage.unit", "usage_unit", "Usage unit"),
      listCost,
      cost,
      currency: get(row, "currency", "Currency") || "USD",
    });
  }
  if (skipped) warnings.push(`${skipped} GCP rows had no usage date or cost and were skipped.`);
  return { records, warnings, skipped };
}
