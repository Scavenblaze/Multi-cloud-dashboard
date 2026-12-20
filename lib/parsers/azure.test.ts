import { describe, expect, it } from "vitest";
import { parseAzure } from "./azure";

const csv = (rows: string[][]) =>
  rows
    .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","))
    .join("\n");

const HEADERS = [
  "Date",
  "CostInBillingCurrency",
  "MeterCategory",
  "MeterSubCategory",
  "MeterName",
  "SubscriptionId",
  "ResourceId",
  "ResourceLocation",
  "Quantity",
  "UnitOfMeasure",
  "BillingCurrency",
  "Tags",
];

describe("parseAzure", () => {
  const text = csv([
    HEADERS,
    ["01/05/2025", "10", "Virtual Machines", "Dv3 Series", "D2 v3", "sub-1", "/subscriptions/s/vmA", "eastus", "24", "Hours", "USD", '"team": "web","env": "dev"'],
    ["01/06/2025", "4", "Storage", "Premium SSD Managed Disks", "P10 Disk", "sub-1", "/subscriptions/s/diskA", "eastus", "1", "Month", "USD", ""],
  ]);
  const { records } = parseAzure(text);

  it("parses US dates and brace-less tag blobs", () => {
    const vm = records.find((r) => r.service === "Virtual Machines");
    expect(vm?.date.toISOString().slice(0, 10)).toBe("2025-01-05");
    expect(vm?.category).toBe("compute");
    expect(vm?.team).toBe("web");
    expect(vm?.env).toBe("dev");
    expect(vm?.sku).toBe("Dv3 Series / D2 v3");
    expect(vm?.provider).toBe("azure");
  });
  it("splits Managed Disks out of Storage", () => {
    const disk = records.find((r) => r.service === "Managed Disks");
    expect(disk?.category).toBe("storage");
  });
});

describe("parseAzure edge cases", () => {
  it("skips rows without a date or cost", () => {
    const r = parseAzure(["Date,MeterCategory,CostInBillingCurrency", ",Virtual Machines,5", "11/01/2026,Virtual Machines,"].join("\n"));
    expect(r.records).toHaveLength(0);
    expect(r.skipped).toBe(2);
    expect(r.warnings[0]).toMatch(/2 Azure rows/);
  });
});

describe("parseAzure with only the required columns", () => {
  it("fills in defaults for everything optional", () => {
    const { records, skipped } = parseAzure("Date,CostInBillingCurrency\n2026-11-01,3\n");
    expect(skipped).toBe(0);
    expect(records).toEqual([
      expect.objectContaining({
        provider: "azure",
        cost: 3,
        service: "Other",
        category: "other",
        sku: "",
        accountId: "unknown",
        accountName: null,
        resourceId: null,
        region: "global",
        team: "untagged",
        currency: "USD",
        tags: {},
      }),
    ]);
  });

  it("keeps an unmapped meter category as the service name", () => {
    const { records } = parseAzure("Date,CostInBillingCurrency,MeterCategory\n2026-11-01,3,Quantum Widgets\n");
    expect(records[0]).toMatchObject({ service: "Quantum Widgets", serviceRaw: "Quantum Widgets" });
  });
});
