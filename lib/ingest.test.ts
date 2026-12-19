import { afterEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/test/db.test";
import { collections } from "./mongodb";
import { importCsv, ImportError } from "./ingest";
import { getRecentImports } from "./queries";
import { saveSettings } from "./settings";

setupTestDb({ resetEach: true });
afterEach(() => vi.unstubAllEnvs());

const AWS_HEADER =
  "lineItem/UsageStartDate,lineItem/UsageAccountId,lineItem/ProductCode,product/ProductName,lineItem/UsageType,lineItem/ResourceId,lineItem/UnblendedCost,lineItem/CurrencyCode,product/region,resourceTags/user:team";
const aws = (rows: string[]) => [AWS_HEADER, ...rows].join("\n");

const AWS_TWO_DAYS = aws([
  "2026-11-01T00:00:00Z,111,AmazonEC2,Amazon EC2,BoxUsage:m5.large,i-ABC,1.50,USD,us-east-1,Web",
  "2026-11-01T06:00:00Z,111,AmazonEC2,Amazon EC2,BoxUsage:m5.large,i-ABC,0.50,USD,us-east-1,Web",
  "2026-11-02T00:00:00Z,111,AmazonS3,Amazon S3,TimedStorage,bucket-1,3.00,USD,us-east-1,",
]);

const GCP = [
  "usage_start_time,project.id,service.description,sku.description,cost,currency,credits,labels,location.region",
  `2026-11-01T00:00:00Z,proj-1,Compute Engine,N2 Instance Core,100,INR,"[{""amount"": -10}]","[{""key"":""team"",""value"":""data""}]",us-central1`,
].join("\n");

const AZURE = [
  "Date,SubscriptionId,MeterCategory,MeterSubCategory,MeterName,ResourceId,CostInBillingCurrency,BillingCurrency,ResourceLocation,Tags",
  `11/01/2026,sub-1,Virtual Machines,D2s v5,D2s v5,/subscriptions/sub-1/vm1,200,INR,eastus,"""team"": ""ops"""`,
].join("\n");

const INVENTORY = [
  "provider,resource_id,resource_type,size,vcpus,state,attached_to,avg_cpu_pct_14d,max_cpu_pct_14d",
  "aws,i-ABC,vm,m5.4xlarge,16,running,,3,9",
  "aws,vol-1,disk,gp3 100 GiB,,available,,,",
].join("\n");

describe("importCsv for billing exports", () => {
  it("rolls line items up per resource-day, converts dollars to rupees and records the import", async () => {
    const doc = await importCsv(AWS_TWO_DAYS, "cur.csv");
    expect(doc).toMatchObject({ kind: "aws", filename: "cur.csv", rows: 3, inserted: 2, updated: 0, skipped: 0 });
    expect(doc.minDate).toEqual(new Date("2026-11-01T00:00:00Z"));
    expect(doc.maxDate).toEqual(new Date("2026-11-02T00:00:00Z"));
    expect(doc.warnings).toEqual(["Converted USD to rupees at ₹88 per USD.", "3 line items rolled up to 2 daily records."]);

    const { costs, imports } = await collections();
    const ec2 = await costs.findOne({ service: "EC2" });
    expect(ec2).toMatchObject({
      provider: "aws",
      cost: 176,
      listCost: 176,
      currency: "INR",
      sourceCurrency: "USD",
      fxRate: 88,
      resourceId: "i-abc",
      team: "web",
      accountId: "111",
      importId: doc._id,
    });
    expect((await costs.findOne({ service: "S3" }))?.team).toBe("untagged");
    expect(await imports.findOne({ _id: doc._id })).toMatchObject({ kind: "aws", inserted: 2 });
  });

  it("updates records instead of duplicating them when a file is imported again", async () => {
    await importCsv(AWS_TWO_DAYS, "cur.csv");
    const again = await importCsv(AWS_TWO_DAYS, "cur.csv");
    expect(again.inserted).toBe(0);
    expect(again.updated).toBe(2);
    const { costs } = await collections();
    expect(await costs.countDocuments()).toBe(2);
  });

  it("uses the saved exchange rate", async () => {
    await saveSettings({ usdInrRate: 90 });
    await importCsv(AWS_TWO_DAYS, "cur.csv");
    const { costs } = await collections();
    expect((await costs.findOne({ service: "S3" }))?.cost).toBe(270);
  });

  it("keeps rupee exports as they are and nets GCP credits", async () => {
    const doc = await importCsv(GCP, "gcp.csv");
    expect(doc.kind).toBe("gcp");
    expect(doc.warnings).toEqual([]);
    const { costs } = await collections();
    const r = await costs.findOne({});
    expect(r).toMatchObject({ provider: "gcp", cost: 90, listCost: 100, currency: "INR", team: "data" });
    expect(r?.sourceCurrency).toBeUndefined();
  });

  it("imports Azure exports", async () => {
    const doc = await importCsv(AZURE, "azure.csv");
    expect(doc.kind).toBe("azure");
    const { costs } = await collections();
    expect(await costs.findOne({})).toMatchObject({ provider: "azure", cost: 200, team: "ops", date: new Date("2026-11-01T00:00:00Z") });
  });

  it("converts other currencies with <CODE>_INR_RATE", async () => {
    vi.stubEnv("EUR_INR_RATE", "100");
    await importCsv(aws(["2026-11-01T00:00:00Z,111,AmazonEC2,Amazon EC2,BoxUsage,i-1,2,EUR,us-east-1,web"]), "eur.csv");
    const { costs } = await collections();
    expect(await costs.findOne({})).toMatchObject({ cost: 200, sourceCurrency: "EUR", fxRate: 100 });
  });

  it("refuses a currency it has no rate for, and stores nothing", async () => {
    const jpy = aws(["2026-11-01T00:00:00Z,111,AmazonEC2,Amazon EC2,BoxUsage,i-1,2,JPY,us-east-1,web"]);
    await expect(importCsv(jpy, "jpy.csv")).rejects.toThrow("jpy.csv: no exchange rate for JPY. Set JPY_INR_RATE to import it.");
    const { costs, imports } = await collections();
    expect(await costs.countDocuments()).toBe(0);
    expect(await imports.countDocuments()).toBe(0);
  });

  it("refuses a file it doesn't recognise", async () => {
    await expect(importCsv("name,amount\nx,1", "mystery.csv")).rejects.toBeInstanceOf(ImportError);
    await expect(importCsv("name,amount\nx,1", "mystery.csv")).rejects.toThrow(/mystery\.csv: could not recognise/);
  });

  it("honours a forced kind and reports skipped rows", async () => {
    const doc = await importCsv(aws(["2026-11-01T00:00:00Z,111,AmazonEC2,Amazon EC2,BoxUsage,i-1,1,INR,us-east-1,web", ",111,AmazonEC2,,,,,,,"]), "x.csv", "aws");
    expect(doc).toMatchObject({ rows: 2, skipped: 1, inserted: 1 });
    expect(doc.warnings).toContain("1 AWS rows had no usage date or cost and were skipped.");
  });

  it("records an empty import without dates", async () => {
    const doc = await importCsv(AWS_HEADER, "empty.csv", "aws");
    expect(doc).toMatchObject({ rows: 0, inserted: 0, minDate: null, maxDate: null });
  });
});

describe("importCsv for the resource inventory", () => {
  it("upserts resources by provider and id", async () => {
    const first = await importCsv(INVENTORY, "inv.csv");
    expect(first).toMatchObject({ kind: "inventory", rows: 2, inserted: 2, updated: 0, minDate: null });
    const { resources } = await collections();
    expect(await resources.findOne({ _id: "aws:vol-1" })).toMatchObject({ state: "unattached", importId: first._id });
    expect(await resources.findOne({ _id: "aws:i-abc" })).toMatchObject({ vcpus: 16, avgCpuPct: 3, state: "running" });

    const second = await importCsv(INVENTORY, "inv.csv");
    expect(second).toMatchObject({ inserted: 0, updated: 2 });
    expect(await resources.countDocuments()).toBe(2);
  });
});

describe("getRecentImports", () => {
  it("lists the newest imports first, up to the limit", async () => {
    await importCsv(GCP, "first.csv");
    await new Promise((r) => setTimeout(r, 5));
    await importCsv(AZURE, "second.csv");
    expect((await getRecentImports()).map((i) => i.filename)).toEqual(["second.csv", "first.csv"]);
    expect(await getRecentImports(1)).toHaveLength(1);
  });
});
