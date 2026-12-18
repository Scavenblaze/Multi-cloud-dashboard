import type { Category } from "../types";
import { categorize, envFromTags, getter, num, parseCsv, parseTagBlob, teamFromTags, utcDay, type ParseResult } from "./common";

const PRODUCT_MAP: Record<string, [string, Category]> = {
  AmazonEC2: ["EC2", "compute"],
  AmazonRDS: ["RDS", "database"],
  AmazonS3: ["S3", "storage"],
  AWSLambda: ["Lambda", "serverless"],
  AmazonCloudWatch: ["CloudWatch", "monitoring"],
  AmazonEKS: ["EKS", "containers"],
  AWSDataTransfer: ["Data Transfer", "network"],
  AmazonDynamoDB: ["DynamoDB", "database"],
  AmazonRedshift: ["Redshift", "analytics"],
  AmazonAthena: ["Athena", "analytics"],
  AmazonVPC: ["VPC", "network"],
  AmazonCloudFront: ["CloudFront", "network"],
  AmazonElastiCache: ["ElastiCache", "database"],
  AmazonECS: ["ECS", "containers"],
};

export function parseAws(text: string): ParseResult {
  const { rows, headers } = parseCsv(text);
  const get = getter(headers);
  const tagCols = headers.filter((h) => /^resourceTags\/user:/i.test(h));
  const warnings: string[] = [];
  let skipped = 0;
  const records: ParseResult["records"] = [];

  for (const row of rows) {
    const date = utcDay(get(row, "lineItem/UsageStartDate", "line_item_usage_start_date"));
    const costStr = get(row, "lineItem/UnblendedCost", "line_item_unblended_cost");
    if (!date || costStr === "") {
      skipped++;
      continue;
    }
    const productCode = get(row, "lineItem/ProductCode", "line_item_product_code");
    const productName = get(row, "product/ProductName", "product_product_name") || productCode;
    const usageType = get(row, "lineItem/UsageType", "line_item_usage_type");

    let [service, category] = PRODUCT_MAP[productCode] ?? [productName || "Other", categorize(productName, usageType)];
    if (productCode === "AmazonEC2") {
      if (/EBS:/i.test(usageType)) [service, category] = ["EBS", "storage"];
      else if (/NatGateway/i.test(usageType)) [service, category] = ["NAT Gateway", "network"];
      else if (/DataTransfer/i.test(usageType)) [service, category] = ["Data Transfer", "network"];
    }

    const tags: Record<string, string> = {};
    for (const col of tagCols) if (row[col]) tags[col.replace(/^resourceTags\/user:/i, "")] = row[col];
    const cur2Tags = get(row, "resource_tags");
    if (cur2Tags) {
      for (const [k, v] of Object.entries(parseTagBlob(cur2Tags))) tags[k.replace(/^user_/, "")] = v;
    }

    const cost = num(costStr);
    const currency = get(row, "lineItem/CurrencyCode", "line_item_currency_code") || "USD";
    const resourceId = get(row, "lineItem/ResourceId", "line_item_resource_id");
    records.push({
      provider: "aws",
      date,
      accountId: get(row, "lineItem/UsageAccountId", "line_item_usage_account_id") || "unknown",
      accountName: get(row, "lineItem/UsageAccountName", "line_item_usage_account_name") || null,
      service,
      serviceRaw: productName,
      category,
      sku: usageType || get(row, "lineItem/LineItemDescription", "line_item_line_item_description"),
      resourceId: resourceId ? resourceId.toLowerCase() : null,
      region: get(row, "product/region", "product_region_code", "product_region") || "global",
      team: teamFromTags(tags),
      env: envFromTags(tags),
      tags,
      usageAmount: num(get(row, "lineItem/UsageAmount", "line_item_usage_amount")),
      usageUnit: get(row, "pricing/unit", "pricing_unit"),
      listCost: cost,
      cost,
      currency,
    });
  }
  if (skipped) warnings.push(`${skipped} AWS rows had no usage date or cost and were skipped.`);
  return { records, warnings, skipped };
}
