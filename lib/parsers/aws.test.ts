import { describe, expect, it } from "vitest";
import { parseAws } from "./aws";

const csv = (rows: string[][]) =>
  rows
    .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","))
    .join("\n");

const LEGACY_HEADERS = [
  "lineItem/UsageStartDate",
  "lineItem/UnblendedCost",
  "lineItem/ProductCode",
  "product/ProductName",
  "lineItem/UsageType",
  "lineItem/UsageAccountId",
  "lineItem/ResourceId",
  "product/region",
  "pricing/unit",
  "lineItem/UsageAmount",
  "lineItem/CurrencyCode",
  "resourceTags/user:team",
];

describe("parseAws (legacy CUR)", () => {
  const text = csv([
    LEGACY_HEADERS,
    ["2025-01-05", "12.50", "AmazonEC2", "Amazon Elastic Compute Cloud", "BoxUsage:m5.large", "111", "i-ABC", "us-east-1", "Hrs", "24", "USD", "data"],
    ["2025-01-05", "3.00", "AmazonEC2", "Amazon Elastic Compute Cloud", "EBS:VolumeUsage.gp3", "111", "vol-1", "us-east-1", "GB-Mo", "100", "USD", "data"],
    ["2025-01-05", "1.00", "AmazonEC2", "Amazon Elastic Compute Cloud", "NatGateway-Hours", "111", "nat-1", "us-east-1", "Hrs", "24", "USD", "data"],
    ["2025-01-05", "0.50", "AmazonEC2", "Amazon Elastic Compute Cloud", "DataTransfer-Out-Bytes", "111", "", "us-east-1", "GB", "5", "USD", "data"],
    ["2025-01-05", "", "AmazonS3", "Amazon S3", "TimedStorage", "111", "b1", "us-east-1", "GB-Mo", "10", "USD", "data"],
  ]);
  const { records, warnings, skipped } = parseAws(text);

  it("splits EC2 usage into EBS, NAT Gateway and Data Transfer", () => {
    expect(records.map((r) => r.service)).toEqual(
      expect.arrayContaining(["EC2", "EBS", "NAT Gateway", "Data Transfer"]),
    );
  });
  it("reads tags and lowercases resource ids", () => {
    expect(records.every((r) => r.team === "data")).toBe(true);
    expect(records.every((r) => r.provider === "aws")).toBe(true);
    const ec2 = records.find((r) => r.service === "EC2");
    expect(ec2?.resourceId).toBe("i-abc");
    expect(ec2?.date.toISOString().slice(0, 10)).toBe("2025-01-05");
  });
  it("skips rows with no cost and warns", () => {
    expect(records).toHaveLength(4);
    expect(skipped).toBe(1);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/skipped/i);
  });
});

describe("parseAws (CUR 2.0)", () => {
  const text = csv([
    [
      "line_item_usage_start_date",
      "line_item_unblended_cost",
      "line_item_product_code",
      "product_product_name",
      "line_item_usage_type",
      "line_item_usage_account_id",
      "line_item_currency_code",
      "resource_tags",
    ],
    ["2025-02-01", "5", "AmazonS3", "Amazon Simple Storage Service", "TimedStorage-ByteHrs", "222", "USD", '{"user_team":"web"}'],
  ]);
  const { records } = parseAws(text);

  it("reads underscored headers and the resource_tags blob", () => {
    expect(records).toHaveLength(1);
    expect(records[0].service).toBe("S3");
    expect(records[0].team).toBe("web");
    expect(records[0].date.toISOString().slice(0, 10)).toBe("2025-02-01");
  });
});

describe("parseAws with only the required columns", () => {
  it("fills in defaults for everything optional", () => {
    const { records, skipped } = parseAws("lineItem/UsageStartDate,lineItem/UnblendedCost\n2026-11-01T00:00:00Z,1.5\n");
    expect(skipped).toBe(0);
    expect(records).toEqual([
      expect.objectContaining({
        provider: "aws",
        cost: 1.5,
        service: "Other",
        serviceRaw: "",
        category: "other",
        accountId: "unknown",
        accountName: null,
        resourceId: null,
        region: "global",
        team: "untagged",
        env: null,
        currency: "USD",
        tags: {},
      }),
    ]);
  });

  it("names an unmapped service after its product code when there's no product name", () => {
    const { records } = parseAws("lineItem/UsageStartDate,lineItem/UnblendedCost,lineItem/ProductCode\n2026-11-01,2,AmazonNewThing\n");
    expect(records[0]).toMatchObject({ service: "AmazonNewThing", serviceRaw: "AmazonNewThing" });
  });
});
